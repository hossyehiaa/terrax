/* /api/auth/:action — single serverless function dispatching all auth
   endpoints (Vercel Hobby caps a deployment at 12 functions; separate
   files for signup/login/verify/resend/google/config/demo/me exceeded it
   and the deployment failed). Handlers live in server/auth_handlers/. */
"use strict";
const { json } = require("../_db");
const HANDLERS = {
  config: require("../../server/auth_handlers/config"),
  demo: require("../../server/auth_handlers/demo"),
  google: require("../../server/auth_handlers/google"),
  login: require("../../server/auth_handlers/login"),
  me: require("../../server/auth_handlers/me"),
  resend: require("../../server/auth_handlers/resend"),
  signup: require("../../server/auth_handlers/signup"),
  verify: require("../../server/auth_handlers/verify"),
};
module.exports = async function (req, res) {
  const action = (req.query && req.query.action) ||
    String(req.url || "").split("?")[0].split("/").filter(Boolean).pop();
  const handler = HANDLERS[action];
  if (!handler) return json(res, { ok: false, error: "NOT_FOUND" }, 404);
  return handler(req, res);
};
