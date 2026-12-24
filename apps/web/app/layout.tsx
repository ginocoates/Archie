import type { ReactNode } from "react";
import "@archie/editor/style";
import "./diagram-font.css";
export const metadata = { title: "Archie" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
