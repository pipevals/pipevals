"use client";

import { useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Logout01Icon,
  Moon01Icon,
  Sun01Icon,
} from "@hugeicons/core-free-icons";
import { PipevalsLogo } from "@/components/pipevals-logo";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { signOut } from "@/lib/auth-client";

const subscribeNever = () => () => {};

function ThemeMenuItems() {
  const { resolvedTheme, setTheme } = useTheme();
  // The theme is only known in the browser: render nothing on the server
  // and in the hydration pass, without an extra render afterwards.
  const mounted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  if (!mounted) return null;
  const isDark = resolvedTheme === "dark";
  return (
    <>
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuItem onClick={() => setTheme(isDark ? "light" : "dark")}>
        {isDark ? (
          <>
            <HugeiconsIcon icon={Sun01Icon} size={16} />
            Light mode
          </>
        ) : (
          <>
            <HugeiconsIcon icon={Moon01Icon} size={16} />
            Dark mode
          </>
        )}
      </DropdownMenuItem>
    </>
  );
}

interface AppHeaderUser {
  name?: string | null;
  image?: string | null;
  email?: string | null;
}

interface AppHeaderProps {
  user?: AppHeaderUser | null;
}

export function AppHeader({ user }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const role = useOrgRoleStore((s) => s.role);

  const initials = user?.name
    ? user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : (user?.email?.[0]?.toUpperCase() ?? "?");

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-background px-8">
      <div className="flex items-center gap-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-foreground hover:opacity-80 transition-opacity"
        >
          <PipevalsLogo size={18} />
        </Link>

        <nav className="flex items-center gap-5">
          {[
            { href: "/pipelines", label: "Pipelines" },
            { href: "/datasets", label: "Datasets" },
            { href: "/settings", label: "Settings" },
          ].map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "text-xs font-medium transition-colors",
                pathname.startsWith(href)
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="flex items-center">
        {user && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted ring-1 ring-border text-[11px] font-medium text-muted-foreground hover:ring-2 hover:ring-ring transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {user.image ? (
                  <Image
                    src={user.image}
                    alt=""
                    width={28}
                    height={28}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  initials
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    {user.name && (
                      <p className="text-sm font-medium">{user.name}</p>
                    )}
                    {role && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] capitalize"
                      >
                        {role}
                      </Badge>
                    )}
                  </div>
                  {user.email && (
                    <p className="text-xs text-muted-foreground truncate">
                      {user.email}
                    </p>
                  )}
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <ThemeMenuItems />
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  signOut({
                    fetchOptions: { onSuccess: () => router.push("/sign-in") },
                  })
                }
              >
                <HugeiconsIcon icon={Logout01Icon} size={16} />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  );
}
