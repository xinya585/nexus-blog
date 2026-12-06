declare module 'highlight.js/lib/core' {
  interface HLJSApi {
    registerLanguage(name: string, language: unknown): void;
    highlight(code: string, options: { language: string; ignoreIllegals?: boolean }): { value: string };
  }
  const hljs: HLJSApi;
  export default hljs;
}

declare module 'highlight.js/lib/languages/*' {
  const language: unknown;
  export default language;
}
