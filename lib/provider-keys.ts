/**
 * The columns of `account` for what GitHub hands over to act in a person's
 * name, all empty. Nothing in the app uses these keys, and GitHub's works for
 * whoever holds it until a year has passed without use. So none is kept. The
 * library has no setting for that.
 */
export const NO_PROVIDER_KEYS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};
