// Vite's `?raw` imports, used by tests to read a config file as text.
declare module '*?raw' {
  const text: string;
  export default text;
}
