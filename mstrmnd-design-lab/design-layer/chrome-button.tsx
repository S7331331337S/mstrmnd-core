"use client";

import { Button } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";

/** Primary CTA — UI SDK Button behavior, chrome + prism fill from the design layer. */
export function ChromeButton({
  className = "",
  ...props
}: ComponentProps<typeof Button>) {
  return <Button className={`chrome-fill pressable ${className}`.trim()} {...props} />;
}
