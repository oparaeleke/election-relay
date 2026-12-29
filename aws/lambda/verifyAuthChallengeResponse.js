"use strict";

exports.handler = async (event) => {
  const expected = event.request.privateChallengeParameters
    ? event.request.privateChallengeParameters.answer
    : "";
  const answer = (event.request.challengeAnswer || "").trim();
  event.response.answerCorrect = /^\d{6}$/.test(answer) && answer === expected;
  return event;
};
