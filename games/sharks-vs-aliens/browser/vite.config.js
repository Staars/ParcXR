import { copyFileSync, mkdirSync } from "node:fs";

export default {
  publicDir: "../../../assets/sharks",
  server: { fs: { allow: [".", "../../../assets/sharks"] } },
  build: { outDir: "dist/sharks-vs-aliens" },
  plugins: [{
    name: "game-launcher",
    apply: "build",
    closeBundle() {
      mkdirSync("dist", { recursive: true });
      copyFileSync("../../index.html", "dist/index.html");
      copyFileSync("../../mariencross/browser/mariencross-spiel.html", "dist/mariencross.html");
      copyFileSync("../../fadenwache/browser/Fadenwache.html", "dist/fadenwache.html");
    },
  }],
};
