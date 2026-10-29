// Vite's `?raw` suffix imports a file as its text (the wrangler.toml guard test in
// ratelimit.test.ts). A script file, not a module, so the wildcard is ambient.
declare module '*?raw' {
  const text: string;
  export default text;
}
