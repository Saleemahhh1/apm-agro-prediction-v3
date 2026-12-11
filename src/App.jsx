import React, { useEffect, useRef, useState } from "react";
import { Route, Routes } from "react-router-dom";
import Header from "./components/Header";
import Landing from "./pages/Landing";
import GetStartedModal from "./components/GetStartedModal";
import Home from "./pages/Home";
import MarketDetails from "./pages/MarketDetails";
import MarketStatusDashboard from "./pages/MarketStatusDashboard";
import PasswordReset from "./pages/PasswordReset";
import { auth } from "./utils/Auth";
import { authApi } from "./utils/authApi";
import { appKit } from "./utils/appKit";
import { setSelectedWalletProvider } from "./utils/walletProvider";

export default function App() {
  const [showModal, setShowModal] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [navigationSearch, setNavigationSearch] = useState("");
  // Never trust localStorage as proof of an active session. Email sessions are
  // restored by the server cookie (/me); wallet sessions by the live wallet provider.
  const [account, setAccount] = useState(null);
  const [authed, setAuthed] = useState(false);
  const [isBNBPrimary, setIsBNBPrimary] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState("");
  const [authView, setAuthView] = useState("welcome");
  const [authProfile, setAuthProfile] = useState(null);
  const authViewRef = useRef(authView);
  const logoutInProgressRef = useRef(false);
  authViewRef.current = authView;

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const verification = params.get("emailVerification");
    if (verification === "success") {
      setAuthNotice("Email confirmed successfully. You can now sign in.");
      setAuthView("login");
      setShowModal(true);
      window.history.replaceState({}, "", window.location.pathname);
    } else if (verification) {
      setAuthNotice("That email confirmation link is invalid or has expired. Please register again or contact support.");
      setAuthView("register");
      setShowModal(true);
      window.history.replaceState({}, "", window.location.pathname);
    }

    authApi.me().then(({ user }) => {
      if (!active || !user) return;
      setAuthed(true);
      setAccount(null);
    }).catch(() => {
      // Email session is optional; wallet connection remains an independent sign-in method.
    });
    return () => { active = false; };
  }, []);

  const handleConnectWallet = async () => {
    try {
      if (!appKit) {
        alert("Wallet connection is not configured yet. Add VITE_PROJECT_ID in Vercel Environment Variables and redeploy.");
        return;
      }
      await appKit.open({ view: "Connect" });
    } catch (error) {
      console.error(error);
      alert(error?.message || "Wallet selector could not be opened.");
    }
  };

  const withAuthRequest = async (operation, successMessage, viewAfter = "login") => {
    setAuthBusy(true);
    setAuthNotice("");
    try {
      const result = await operation();
      setAuthNotice(result.message || successMessage);
      if (result.user) {
        setAuthed(true);
        // Preserve an already-connected wallet so onboarding can verify and link it.
        if (viewAfter === "walletRecovery") {
          setAuthProfile(result.user);
          setAuthView("walletRecovery");
          setShowModal(true);
        } else {
          setShowModal(false);
        }
      } else {
        setAuthView(viewAfter);
      }
    } catch (error) {
      setAuthNotice("");
      alert(error.message || "Authentication failed. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = form => withAuthRequest(
    () => authApi.register(form),
    "Registration received. Check your email for the confirmation link.",
    "login"
  );
  const handleLogin = form => withAuthRequest(
    () => authApi.login(form),
    "Signed in successfully.",
    "walletRecovery"
  );
  const handleResendVerification = form => withAuthRequest(
    () => authApi.resendVerification(form),
    "If the account exists and is not yet verified, a new confirmation link will be sent.",
    "login"
  );
  const handleWalletRecovery = user => {
    setAuthed(true);
    setAuthProfile(user);
    setAuthNotice("Your APM account has been recovered successfully.");
    setShowModal(false);
    setAuthView("welcome");
  };

  const handleForgotPassword = form => withAuthRequest(
    () => authApi.forgotPassword(form),
    "If an account exists for that email, a password reset link will be sent.",
    "recovery"
  );

  const handleLogout = async () => {
    if (logoutInProgressRef.current) return;
    logoutInProgressRef.current = true;

    // Clear local APM state immediately so a slow API or wallet provider cannot
    // leave the Logout action appearing stuck.
    auth.logout();
    setAuthed(false);
    setAccount(null);
    setSelectedWalletProvider(null);
    setNavigationOpen(false);
    setShowModal(false);

    const serverLogout = authApi.logout().catch(error => {
      console.warn("Server sign-out did not complete:", error);
    });
    const walletLogout = appKit
      ? Promise.resolve().then(() => appKit.disconnect()).catch(error => {
          console.warn("Wallet disconnect did not complete:", error);
        })
      : Promise.resolve();
    const waitAtMost = (promise, milliseconds) => Promise.race([
      promise,
      new Promise(resolve => setTimeout(resolve, milliseconds))
    ]);

    await Promise.allSettled([
      waitAtMost(serverLogout, 2800),
      waitAtMost(walletLogout, 1600)
    ]);
    window.location.replace("/");
  };

  useEffect(() => {
    const interval = setInterval(() => setIsBNBPrimary(previous => !previous), 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!appKit) return undefined;
    const unsubscribeAccount = appKit.subscribeAccount(state => {
      if (logoutInProgressRef.current) return;
      if (state?.isConnected && state?.address) {
        auth.loginWithWallet(state.address);
        setAccount(state.address);
        setAuthed(true);
        if (authViewRef.current !== "walletRecovery" && authViewRef.current !== "walletLogin") setShowModal(false);
      } else {
        const walletUser = auth.getUser();
        if (walletUser?.type === "wallet") auth.logout();
        setAccount(null);
        // Do not sign out an independently authenticated email session on wallet disconnect.
        authApi.me().then(() => setAuthed(true)).catch(() => setAuthed(false));
      }
    });
    const unsubscribeProviders = appKit.subscribeProviders(state => {
      setSelectedWalletProvider(state?.eip155 || null);
    });
    return () => {
      if (typeof unsubscribeAccount === "function") unsubscribeAccount();
      if (typeof unsubscribeProviders === "function") unsubscribeProviders();
    };
  }, []);

  return (
    <div className="min-h-screen bg-darkBg text-white">
      <Header isBNBPrimary={isBNBPrimary} authed={authed} account={account} onConnectWallet={handleConnectWallet} onGetStarted={() => { setAuthNotice(""); setAuthView("welcome"); setShowModal(true); }} onLogout={handleLogout} onOpenNavigation={(term = "") => { setNavigationSearch(typeof term === "string" ? term : ""); setNavigationOpen(true); }} />
      <Routes>
        <Route path="/" element={authed ? <Home account={account} navigationOpen={navigationOpen} navigationSearch={navigationSearch} onCloseNavigation={() => setNavigationOpen(false)} onLogout={handleLogout} /> : <Landing onGetStarted={() => { setAuthNotice(""); setAuthView("welcome"); setShowModal(true); }} />} />
        <Route path="/market/:id" element={<MarketDetails account={account} />} />
        <Route path="/markets/:status" element={<MarketStatusDashboard />} />
        <Route path="/reset-password" element={<PasswordReset />} />
        <Route path="*" element={<Landing onGetStarted={() => setShowModal(true)} />} />
      </Routes>
      <GetStartedModal
        open={showModal}
        onClose={() => setShowModal(false)}
        onConnectWallet={handleConnectWallet}
        onRegister={handleRegister}
        onLogin={handleLogin}
        onForgotPassword={handleForgotPassword}
        onResendVerification={handleResendVerification}
        busy={authBusy}
        notice={authNotice}
        initialView={authView}
        account={account}
        profile={authProfile}
        onProfileUpdated={setAuthProfile}
        onWalletRecovery={handleWalletRecovery}
      />
    </div>
  );
}
