import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useDesktopUpdateMenu } from "./useDesktopUpdateMenu.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import type { DesktopUpdateButtonProps } from "./contract.js";

export function DesktopUpdateButton({ isDesktop = false, className }: DesktopUpdateButtonProps) {
  const { intl } = useZCodeIntl();
  const update = useDesktopUpdateMenu(isDesktop);
  if (!update.visible) return null;
  const label = intl.formatMessage({ id: update.labelId }, update.labelValues);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn("max-w-48 text-foreground [app-region:no-drag]", className)}
      disabled={update.disabled}
      onClick={update.checkForUpdates}
      title={label}
      aria-label={label}
      data-testid="desktop-update-button"
    >
      <RefreshCwIcon className="size-3.5" />
      <span className="truncate">{label}</span>
    </Button>
  );
}
