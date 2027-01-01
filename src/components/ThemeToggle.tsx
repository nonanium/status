import { Moon, Sun } from "lucide-react";
import { Button, useTheme } from "@nonanium/ui";

export function ThemeToggle({ className }: { className: string }) {
  const { resolvedPolarity, setTheme } = useTheme();
  const isDark = resolvedPolarity === "dark";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={className}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}
