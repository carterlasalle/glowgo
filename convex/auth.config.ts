// Client-side auth config: the backend uses `domain` as the expected token
// issuer. On self-hosted backends CONVEX_SITE_URL is built-in/unsettable, so
// fall back to the site-proxy origin the auth package signs with.
export default {
  providers: [
    {
      domain:
        process.env.CONVEX_SITE_URL ??
        process.env.AUTH_DOMAIN ??
        "http://127.0.0.1:3211",
      applicationID: "convex",
    },
  ],
};
