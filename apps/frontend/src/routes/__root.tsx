import { createRootRoute, Outlet } from "@tanstack/react-router";

import { ThemeToggle } from "../components/ThemeToggle";

export const Route = createRootRoute({
  component: () => (
    <div className="min-h-screen bg-background text-foreground">
      <div className="relative mx-auto max-w-224 px-5 pt-8 pb-12 sm:px-8! sm:pt-16!">
        <ThemeToggle className="absolute top-8 right-3 sm:top-16! sm:right-6!" />
        <Outlet />
      </div>
    </div>
  ),
  notFoundComponent: () => (
    <main className="py-6">
      <h1 className="font-display text-[1.75rem] leading-9 font-medium sm:text-[2rem] sm:leading-10">
        Page not found
      </h1>
      <p className="mt-4">
        <a href="/" className="text-primary underline underline-offset-4">
          Go to the status page
        </a>
      </p>
    </main>
  ),
});
