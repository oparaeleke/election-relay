"use strict";

/**
 * Passwordless session:
 *   first call issues CUSTOM_CHALLENGE,
 *   a correct answer issues tokens,
 *   three misses fail the session.
 * The Android client answers with USERNAME + ANSWER and treats another
 * CUSTOM_CHALLENGE as "code not accepted".
 */
exports.handler = async (event) => {
  const session = event.request.session || [];
  const last = session.length > 0 ? session[session.length - 1] : null;

  if (session.length === 0) {
    event.response.issueTokens = false;
    event.response.failAuthentication = false;
    event.response.challengeName = "CUSTOM_CHALLENGE";
    return event;
  }

  const passed = last.challengeResult === true || last.challengeResult === "true";
  if (last.challengeName === "CUSTOM_CHALLENGE" && passed) {
    event.response.issueTokens = true;
    event.response.failAuthentication = false;
    return event;
  }

  if (session.length >= 3) {
    event.response.issueTokens = false;
    event.response.failAuthentication = true;
    return event;
  }

  event.response.issueTokens = false;
  event.response.failAuthentication = false;
  event.response.challengeName = "CUSTOM_CHALLENGE";
  return event;
};
