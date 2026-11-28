const config = {
  async rewrites() {
    return [{ source: "/actions.json", destination: "/api/actions/manifest" }];
  },
};

export default config;
