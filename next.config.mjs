const config = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async rewrites() {
    return [{ source: "/actions.json", destination: "/api/actions/manifest" }];
  },
};

export default config;
