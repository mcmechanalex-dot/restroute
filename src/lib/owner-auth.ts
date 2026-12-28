import { createServerFn } from "@tanstack/react-start";

export const OWNER_SESSION_KEY = "restroute-owner-session";

export const signInOwner = createServerFn({ method: "POST" })
  .validator((input: { username?: string; password?: string; stay?: boolean }) => ({
    username: typeof input?.username === "string" ? input.username : "",
    password: typeof input?.password === "string" ? input.password : "",
    stay: input?.stay !== false,
  }))
  .handler(async ({ data }) => {
    const { ownerLogin } = await import("./owner-auth.server");
    return ownerLogin(data.username, data.password, data.stay);
  });

export const checkOwnerSession = createServerFn({ method: "POST" })
  .validator((input: { token?: string }) => ({ token: typeof input?.token === "string" ? input.token : "" }))
  .handler(async ({ data }) => {
    const { ownerTokenOk } = await import("./owner-auth.server");
    return { ok: ownerTokenOk(data.token) };
  });
