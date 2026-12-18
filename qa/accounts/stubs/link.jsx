import React from "react";
export default function Link({ href, children, ...rest }) {
  return <a href={href} onClick={(e) => { if (e.metaKey) return; e.preventDefault(); history.pushState({}, "", href); window.__rerender?.(); }} {...rest}>{children}</a>;
}
