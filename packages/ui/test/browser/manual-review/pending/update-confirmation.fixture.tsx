import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ConfirmDialogHost } from "@/ConfirmDialog.js";
import { AlertDialogHost } from "@/AlertDialogHost.js";
import { ZCodeIntlProvider, useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useConfirmDialogStore } from "@/store/confirmDialogStore.js";
import { useAlertDialogStore } from "@/store/alertDialogStore.js";
import "@/styles.css";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.className = `${theme} theme-zai-${theme} platform-windows-desktop`;

function Fixture() {
  const { intl } = useZCodeIntl();
  const [choice, setChoice] = useState("pending");
  const requestChoice = useConfirmDialogStore((state) => state.requestChoice);
  const open = (update: boolean) => {
    setChoice("pending");
    void requestChoice({
      ...(update ? { presentation: "update-confirmation" as const } : {}),
      testId: "confirmation-fixture",
      title: intl.formatMessage({ id: "updateReady.confirm.title" }, { version: "3.19.0" }),
      description: intl.formatMessage({ id: "updateReady.confirm.description" }),
      confirmLabel: intl.formatMessage({ id: "updateReady.confirm.ok" }),
      cancelLabel: intl.formatMessage({ id: "updateReady.confirm.cancel" }),
    }).then(setChoice);
  };
  return (
    <main className="min-h-dvh bg-background p-5 text-foreground">
      <button data-testid="open-update" onClick={() => open(true)}>
        Update
      </button>
      <button data-testid="open-default" onClick={() => open(false)}>
        Default
      </button>
      <button
        data-testid="open-delete"
        onClick={() => {
          setChoice("pending");
          void requestChoice({
            title: "删除子智能体",
            confirmLabel: intl.formatMessage({ id: "common.delete" }),
            confirmVariant: "destructive",
            testId: "confirmation-fixture",
          }).then(setChoice);
        }}
      >
        Delete
      </button>
      <button
        data-testid="open-alert"
        onClick={() => {
          setChoice("pending");
          void useAlertDialogStore
            .getState()
            .requestAlert({ title: "操作提示" })
            .then((value) => setChoice(String(value)));
        }}
      >
        Alert
      </button>
      <output data-testid="choice">{choice}</output>
      <ConfirmDialogHost />
      <AlertDialogHost />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <ZCodeIntlProvider initialLocale={params.get("locale") === "en-US" ? "en-US" : "zh-CN"}>
    <Fixture />
  </ZCodeIntlProvider>,
);
