"use client";

import { flushSync } from "react-dom";
import { useEffect, useMemo, useState } from "react";
import { getInvoiceHistory } from "./actions";
import InvoicePrintDocument, {
  getInvoicePrintTitle,
  type PrintableInvoice,
} from "./InvoicePrintDocument";
import type {
  InvoiceHistoryInvoice,
  InvoiceHistoryLine,
  InvoiceHistoryType,
} from "./invoice-history-types";

const wholeAmountFormatter = new Intl.NumberFormat("es-VE", {
  maximumFractionDigits: 0,
});
const decimalSeparator =
  new Intl.NumberFormat("es-VE")
    .formatToParts(1.1)
    .find((part) => part.type === "decimal")?.value ?? ".";
const emptyInvoices: InvoiceHistoryInvoice[] = [];

function formatStoredAmount(value: string): string {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) {
    throw new Error("Una factura del historial contiene un importe inválido.");
  }

  const whole = wholeAmountFormatter.format(BigInt(match[1]));
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return `${whole}${decimalSeparator}${fraction}`;
}

function toPrintableLine(line: InvoiceHistoryLine) {
  return {
    description: line.description,
    quantity: line.quantity,
    unitPrice: formatStoredAmount(line.unitPrice),
    total: formatStoredAmount(line.amount),
  };
}

function toPrintableInvoice(invoice: InvoiceHistoryInvoice): PrintableInvoice {
  const common = {
    invoiceNumber: invoice.invoiceNumber,
    date: invoice.date,
    issuer: invoice.issuer,
    total: formatStoredAmount(invoice.total),
  };

  if (invoice.type === "client") {
    return {
      ...common,
      type: "client",
      recipient: invoice.recipient,
      items: invoice.items.map(toPrintableLine),
    };
  }

  return {
    ...common,
    type: "actor",
    recipient: invoice.recipient,
    series: invoice.series.map((series) => ({
      name: series.name,
      concepts: series.concepts.map((line) => ({
        ...toPrintableLine(line),
        character: line.character ?? "",
      })),
    })),
  };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

function getSearchableText(invoice: InvoiceHistoryInvoice): string {
  const common = [
    invoice.invoiceNumber,
    invoice.date,
    invoice.issuer.representative,
    invoice.issuer.email,
    invoice.issuer.location,
  ];

  if (invoice.type === "client") {
    return normalizeSearchText(
      [
        ...common,
        invoice.recipient.companyName,
        invoice.recipient.registrationNumber,
        invoice.recipient.fiscalAddress,
        invoice.recipient.country,
        invoice.recipient.state,
        ...invoice.items.map((item) => item.description),
      ].join(" "),
    );
  }

  return normalizeSearchText(
    [
      ...common,
      invoice.recipient.name,
      invoice.recipient.paymentMethod,
      invoice.recipient.id,
      ...invoice.series.flatMap((series) => [
        series.name,
        ...series.concepts.flatMap((concept) => [
          concept.character ?? "",
          concept.description,
        ]),
      ]),
    ].join(" "),
  );
}

function getRecipientName(invoice: InvoiceHistoryInvoice): string {
  return invoice.type === "client"
    ? invoice.recipient.companyName
    : invoice.recipient.name;
}

function getLineCount(invoice: InvoiceHistoryInvoice): number {
  return invoice.type === "client"
    ? invoice.items.length
    : invoice.series.reduce(
        (total, series) => total + series.concepts.length,
        0,
      );
}

function formatInvoiceDate(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString("es-VE");
}

function openPrintDialog(title: string): void {
  const originalTitle = document.title;
  document.title = title;
  const restoreTitle = () => {
    document.title = originalTitle;
    window.removeEventListener("afterprint", restoreTitle);
  };
  window.addEventListener("afterprint", restoreTitle, { once: true });

  try {
    window.print();
  } finally {
    restoreTitle();
  }
}

export default function InvoiceHistory({
  active,
  invoicePaymentDetails,
}: {
  active: boolean;
  invoicePaymentDetails: string[];
}) {
  const [invoiceType, setInvoiceType] = useState<InvoiceHistoryType>("client");
  const [search, setSearch] = useState("");
  const [printError, setPrintError] = useState<string | null>(null);
  const [printableInvoice, setPrintableInvoice] =
    useState<PrintableInvoice | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const requestKey = `${invoiceType}:${refreshKey}`;
  const [historyLoadState, setHistoryLoadState] = useState<{
    key: string;
    invoices?: InvoiceHistoryInvoice[];
    message?: string;
  } | null>(null);
  const currentLoadState =
    historyLoadState?.key === requestKey ? historyLoadState : null;
  const invoices = currentLoadState?.invoices ?? emptyInvoices;
  const loading = active && currentLoadState === null;
  const error = currentLoadState?.message ?? null;

  useEffect(() => {
    if (!active) {
      return;
    }

    let current = true;

    void getInvoiceHistory(invoiceType)
      .then((result) => {
        if (!current) {
          return;
        }
        if (result.ok) {
          setHistoryLoadState({
            key: requestKey,
            invoices: result.invoices,
          });
        } else {
          setHistoryLoadState({ key: requestKey, message: result.message });
        }
      })
      .catch((requestError: unknown) => {
        console.error("Invoice history request failed:", requestError);
        if (current) {
          setHistoryLoadState({
            key: requestKey,
            message: "No se pudo cargar el historial. Inténtalo de nuevo.",
          });
        }
      });

    return () => {
      current = false;
    };
  }, [active, invoiceType, refreshKey, requestKey]);

  const visibleInvoices = useMemo(() => {
    const normalizedSearch = normalizeSearchText(search.trim());
    if (!normalizedSearch) {
      return invoices;
    }
    return invoices.filter((invoice) =>
      getSearchableText(invoice).includes(normalizedSearch),
    );
  }, [invoices, search]);

  function handlePrintInvoice(invoice: InvoiceHistoryInvoice) {
    setPrintError(null);
    try {
      const printable = toPrintableInvoice(invoice);
      flushSync(() => setPrintableInvoice(printable));
      openPrintDialog(getInvoicePrintTitle(printable));
    } catch (printRequestError) {
      console.error("Invoice history print failed:", printRequestError);
      setPrintError("No se pudo abrir el diálogo de impresión.");
    }
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Historial de facturas</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Consulta e imprime las facturas guardadas en MongoDB.
          </p>
        </div>
        <button
          className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-medium transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          disabled={loading}
          onClick={() => setRefreshKey((current) => current + 1)}
          type="button"
        >
          Actualizar
        </button>
      </div>

      <div
        aria-label="Tipo de factura"
        className="flex w-full max-w-[420px] gap-2 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-1"
        role="tablist"
      >
        {(["client", "actor"] as const).map((type) => {
          const selected = type === invoiceType;
          const label = type === "client" ? "Clientes" : "Actores";

          return (
            <button
              aria-controls="invoice-history-panel"
              aria-selected={selected}
              className={`min-h-10 min-w-0 flex-1 rounded-md px-4 text-sm font-medium transition ${
                selected
                  ? "bg-[var(--accent)] text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-white"
              }`}
              id={`invoice-history-tab-${type}`}
              key={type}
              onClick={() => {
                if (type !== invoiceType) {
                  setInvoiceType(type);
                  setSearch("");
                }
              }}
              role="tab"
              type="button"
            >
              {label}
            </button>
          );
        })}
      </div>

      <section
        aria-labelledby={`invoice-history-tab-${invoiceType}`}
        className="grid gap-4"
        id="invoice-history-panel"
        role="tabpanel"
      >
        <label className="grid gap-1.5 text-sm font-medium">
          Buscar factura
          <input
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--window-bg)] px-3 text-sm text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/30"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Número, nombre, fecha o descripción"
            type="search"
            value={search}
          />
        </label>

        {loading ? (
          <p className="py-6 text-center text-sm text-[var(--text-muted)]">
            Cargando facturas…
          </p>
        ) : error ? (
          <div className="grid gap-3 rounded-lg border border-[#c01c28]/50 bg-[#c01c28]/10 p-4 text-sm text-[#ffb4ab]">
            <p role="alert">{error}</p>
            <button
              className="justify-self-start rounded-md border border-[#c01c28]/50 px-3 py-2 font-medium transition hover:bg-[#c01c28]/15"
              onClick={() => setRefreshKey((current) => current + 1)}
              type="button"
            >
              Reintentar
            </button>
          </div>
        ) : visibleInvoices.length > 0 ? (
          <div className="grid gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              {visibleInvoices.length}{" "}
              {visibleInvoices.length === 1 ? "factura" : "facturas"}
            </p>
            <ul className="grid gap-3">
              {visibleInvoices.map((invoice) => {
                const formattedTotal = formatStoredAmount(invoice.total);
                const lineCount = getLineCount(invoice);

                return (
                  <li
                    className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-4"
                    key={`${invoice.type}-${invoice.invoiceNumber}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        {getRecipientName(invoice)}
                      </p>
                      <p className="mt-1 text-sm text-[var(--text-muted)]">
                        {invoice.invoiceNumber} ·{" "}
                        {formatInvoiceDate(invoice.date)} · {lineCount}{" "}
                        {lineCount === 1 ? "concepto" : "conceptos"}
                      </p>
                      <p className="mt-1 text-sm font-medium">
                        USD {formattedTotal}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        className="rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)]"
                        onClick={() => handlePrintInvoice(invoice)}
                        type="button"
                      >
                        Imprimir
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--text-muted)]">
            {invoices.length === 0
              ? "No hay facturas guardadas para esta categoría."
              : "No se encontraron facturas con esa búsqueda."}
          </p>
        )}

        {printError ? (
          <p
            className="rounded-md border border-[#c01c28]/50 bg-[#c01c28]/10 px-3 py-2 text-sm text-[#ffb4ab]"
            role="alert"
          >
            {printError}
          </p>
        ) : null}
      </section>

      {printableInvoice ? (
        <InvoicePrintDocument
          invoice={printableInvoice}
          invoicePaymentDetails={invoicePaymentDetails}
        />
      ) : null}
    </div>
  );
}
