"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Mark } from "./mark";

const PAGES = [
  ["/", "Check a bill"],
  ["/cases", "Your cases"],
  ["/price-books", "Price books"],
  ["/real-bills", "Real bills"],
  ["/results", "Results"],
] as const;

/** The highlight on a glass control follows the pointer, as it would on real glass. */
function followPointer({ target, clientX, clientY }: PointerEvent) {
  const glass = target instanceof Element ? target.closest<HTMLElement>(".glass") : null;
  if (!glass) return;
  const box = glass.getBoundingClientRect();
  glass.style.setProperty("--gx", `${clientX - box.left}px`);
  glass.style.setProperty("--gy", `${clientY - box.top}px`);
}

export function Bar() {
  const path = usePathname();
  useEffect(() => {
    document.addEventListener("pointermove", followPointer, { passive: true });
    return () => document.removeEventListener("pointermove", followPointer);
  }, []);
  return (
    <nav className="bar glass" aria-label="Main">
      <Link href="/" className="name">
        <Mark />
        To The Cent
      </Link>
      {PAGES.map(([href, label]) => {
        const here = path === href || (href !== "/" && path.startsWith(`${href}/`));
        return (
          <Link key={href} href={href} aria-current={here ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
