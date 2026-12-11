/**
 * Revoke a newly issued credential after delivery failure without resetting
 * its database-backed cooldown. The hash guard prevents an older request from
 * clearing a credential issued by a newer request.
 */
export async function rollbackIssuedCredential({
  UserModel,
  userId,
  credentialHash,
  hashField,
  expiryField,
  setFields
}) {
  if (!UserModel || !userId || !credentialHash || !hashField || !expiryField) {
    throw new TypeError("A user model, user id, credential hash, and credential fields are required");
  }

  const update = {
    $unset: { [hashField]: "", [expiryField]: "" }
  };
  if (setFields && Object.keys(setFields).length) update.$set = setFields;

  return UserModel.updateOne(
    { _id: userId, [hashField]: credentialHash },
    update
  );
}
