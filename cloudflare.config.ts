// windward.day: site/ deployed as an assets-only Worker (npm run deploy, which runs `cf deploy ./site`).
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "windward",
    compatibilityDate: "2026-11-27",
    domains: ["windward.day"],
  },
});
