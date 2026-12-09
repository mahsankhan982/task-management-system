"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CalendarDays, Inbox, LayoutDashboard, PanelsTopLeft } from "lucide-react";

const links = [
  { href: "/dashboard/boards?view=inbox", label: "Inbox", icon: Inbox, key: "inbox" },
  { href: "/dashboard/boards?view=planner", label: "Planner", icon: CalendarDays, key: "planner" },
  { href: "/dashboard/boards?view=board", label: "Board", icon: LayoutDashboard, key: "board" },
  { href: "/dashboard/boards?switch=1", label: "Switch boards", icon: PanelsTopLeft, key: "switch" },
];

export default function MobileNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const view = searchParams.get("view");
  const switchOpen = searchParams.get("switch") === "1";

  return (
    <nav className="fixed bottom-4 left-1/2 z-[80] flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1.5 shadow-2xl backdrop-blur">
      {links.map(({ href, label, icon: Icon, key }) => {
        const active =
          pathname.startsWith("/dashboard/boards") &&
          (key === "switch"
            ? switchOpen
            : !switchOpen && (view === key || (key === "board" && !view)));
        const [path, query] = href.split("?");
        const params = new URLSearchParams(query);
        if (pathname === "/dashboard/boards") {
          for (const param of ["boardId", "creativeListId"]) {
            const value = searchParams.get(param);
            if (value) params.set(param, value);
          }
        }

        return (
          <Link
            key={key}
            href={`${path}?${params}`}
            className={`flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-center text-xs font-medium transition sm:min-w-[96px] sm:gap-2 sm:px-3 sm:text-sm ${
              active
                ? "bg-blue-50 text-[#0c66e4]"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Icon size={17} className="shrink-0" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
