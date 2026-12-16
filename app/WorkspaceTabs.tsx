"use client";

import { useState } from "react";
import InvoiceBuilder from "./facturas/InvoiceBuilder";
import InvoiceHistory from "./facturas/InvoiceHistory";

const workspaceTabs = [
  {
    id: "generate",
    label: "Generar factura",
  },
  {
    id: "history",
    label: "Historial de facturas",
  },
  {
    id: "upload",
    label: "Cargar facturas",
  },
] as const;

type WorkspaceTabId = (typeof workspaceTabs)[number]["id"];

export default function WorkspaceTabs({
  accountEmail,
  accountName,
  invoicePaymentDetails,
}: {
  accountEmail: string;
  accountName: string;
  invoicePaymentDetails: string[];
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>("generate");

  return (
    <section className="grid min-h-[480px] w-full grid-cols-1 gap-6 rounded-2xl border border-[var(--border)] bg-[var(--surface-bg)] p-5 shadow-[0_8px_24px_rgba(0,0,0,.12)] sm:grid-cols-[minmax(200px,0.6fr)_minmax(0,1.4fr)] sm:gap-8 sm:p-8">
      <nav
        aria-label="Secciones de facturación"
        className="flex flex-col gap-4"
      >
        {workspaceTabs.map((tab) => {
          const isActive = tab.id === activeTab;

          return (
            <button
              key={tab.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              aria-controls={`workspace-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[76px] w-full items-center rounded-2xl border px-5 text-left text-base font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                isActive
                  ? "border-[var(--accent)] bg-[var(--surface-hover)] text-white shadow-[0_2px_8px_rgba(0,0,0,.16)]"
                  : "border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div className="min-h-[320px] rounded-2xl border border-[var(--border)] bg-transparent p-5 sm:min-h-0 sm:p-6">
        {workspaceTabs.map((tab) => (
          <div
            aria-label={tab.label}
            hidden={tab.id !== activeTab}
            id={`workspace-panel-${tab.id}`}
            key={tab.id}
            role="region"
          >
            {tab.id === "generate" ? (
              <InvoiceBuilder
                accountEmail={accountEmail}
                accountName={accountName}
                invoicePaymentDetails={invoicePaymentDetails}
              />
            ) : tab.id === "history" ? (
              <InvoiceHistory
                active={tab.id === activeTab}
                invoicePaymentDetails={invoicePaymentDetails}
              />
            ) : (
              <div>
                <h2 className="text-lg font-semibold">{tab.label}</h2>
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  Esta sección estará disponible más adelante.
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
