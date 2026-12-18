import React from "react";
export default function Image({ src, alt, width, height, ...rest }) { return <img src={typeof src === "string" ? src : src?.src} alt={alt} {...rest} />; }
