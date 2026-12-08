declare module 'virtual:field-guide' {
  const guide: ReturnType<typeof import('../../../../tools/field-guide/compile').compileGuide>;
  export default guide;
}
