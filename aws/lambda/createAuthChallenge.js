"use strict";

const crypto = require("crypto");
const { SESClient, SendEmailCommand } = require("@aws-sdk/client-ses");

const ses = new SESClient({});

exports.handler = async (event) => {
  if (event.request.challengeName !== "CUSTOM_CHALLENGE") return event;

  const previous = event.request.session || [];
  const carried = previous.length > 0 ? previous[previous.length - 1].challengeMetadata : "";
  const existing = carried && carried.startsWith("CODE-") ? carried.slice("CODE-".length) : "";
  const code = /^\d{6}$/.test(existing) ? existing : sixDigits();

  const email = (event.request.userAttributes && event.request.userAttributes.email) || event.userName;
  event.response.publicChallengeParameters = {
    message: `Enter the 6-digit code sent to ${email}.`,
    delivery: email,
  };
  event.response.privateChallengeParameters = { answer: code };
  event.response.challengeMetadata = `CODE-${code}`;

  if (existing) return event;

  const from = process.env.SES_FROM_EMAIL;
  if (!from) {
    console.error("SES_FROM_EMAIL is empty; the sign-in code was not mailed");
    throw new Error("Email delivery is not configured.");
  }

  await ses.send(new SendEmailCommand({
    Source: from,
    Destination: { ToAddresses: [email] },
    Message: {
      Subject: { Data: "Election Relay sign-in code", Charset: "UTF-8" },
      Body: {
        Text: {
          Data: `Your Election Relay sign-in code is ${code}. It can be used once for this attempt.`,
          Charset: "UTF-8",
        },
      },
    },
  }));
  console.log(`sign-in code mailed to ${email}`);
  return event;
};

function sixDigits() {
  return String(crypto.randomInt(100000, 1000000));
}
