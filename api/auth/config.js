/* GET /api/auth/config — public auth capabilities (no secrets). */
"use strict";
const { json } = require("../_db");
const A = require("../_auth");
module.exports = async function (req, res) {
  return json(res, { ok: true, googleClientId: process.env.GOOGLE_CLIENT_ID || null, emailVerification: A.senderConfigured() });
};
