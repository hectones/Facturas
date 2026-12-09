"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { saveInvoice } from "./actions";
import type { InvoiceSaveRequest } from "./invoice-types";

type InvoiceItem = {
  id: number;
  character?: string;
  description: string;
  quantity: string;
  unitPrice: string;
  seriesName?: string;
};

type ActorSeries = {
  id: number;
  name: string;
  concepts: Array<{
    id: number;
    character: string;
    description: string;
    quantity: string;
    unitPrice: string;
  }>;
};

type InvoiceType = "client" | "actor";

type InvoiceDraft = {
  serial: string;
  date: string;
  representative: string;
  issuerEmail: string;
  issuerLocation: string;
  actorName: string;
  actorPaymentMethod: string;
  actorId: string;
  companyName: string;
  registrationNumber: string;
  fiscalAddress: string;
  country: string;
  state: string;
  items: InvoiceItem[];
  series: ActorSeries[];
};

type InvoiceCalculator = {
  memory: WebAssembly.Memory;
  calculateLineCents: (quantityHundredths: bigint, unitPriceCents: bigint) => bigint;
  calculateTotalCents: (
    quantitiesPointer: number,
    unitPricesPointer: number,
    count: number,
  ) => bigint;
};

type ParsedItem = {
  quantityHundredths: bigint;
  unitPriceCents: bigint;
};

type CalculationResult = {
  lineTotals: Array<bigint | null>;
  totalCents: bigint | null;
  error: string | null;
};

const maximumUnsignedValue = BigInt("18446744073709551615");
const currencyFormatter = new Intl.NumberFormat("es-VE", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const amountFormatter = new Intl.NumberFormat("es-VE", {
  maximumFractionDigits: 0,
});
const decimalSeparator =
  new Intl.NumberFormat("es-VE")
    .formatToParts(1.1)
    .find((part) => part.type === "decimal")?.value ?? ".";
const inputClass =
  "mt-1 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--window-bg)] px-3 text-sm text-[var(--text)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/30";

function parseTwoDecimals(value: string): bigint | null {
  const match = /^(\d{1,14})(?:[.,](\d{0,2}))?$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  const valueInMinorUnits = whole * BigInt(100) + fraction;

  return valueInMinorUnits <= maximumUnsignedValue ? valueInMinorUnits : null;
}

function sanitizeDecimalInput(value: string): string {
  const numericValue = value.replace(/[^\d.,]/g, "");
  const separatorIndex = numericValue.search(/[.,]/);
  const whole =
    separatorIndex < 0
      ? numericValue.slice(0, 14)
      : numericValue.slice(0, separatorIndex).slice(0, 14);

  if (separatorIndex < 0) {
    return whole;
  }

  const separator = numericValue[separatorIndex];
  const fraction = numericValue
    .slice(separatorIndex + 1)
    .replace(/[.,]/g, "")
    .slice(0, 2);

  return `${whole || "0"}${separator}${fraction}`;
}

function parseItems(items: InvoiceItem[]): ParsedItem[] | null {
  if (items.length === 0) {
    return null;
  }

  const parsedItems: ParsedItem[] = [];

  for (const item of items) {
    const quantityHundredths = parseTwoDecimals(item.quantity);
    const unitPriceCents = parseTwoDecimals(item.unitPrice);

    if (
      quantityHundredths === null ||
      quantityHundredths === BigInt(0) ||
      unitPriceCents === null
    ) {
      return null;
    }

    parsedItems.push({ quantityHundredths, unitPriceCents });
  }

  return parsedItems;
}

function formatCents(amount: bigint | null): string {
  if (amount === null) {
    return "—";
  }

  const whole = currencyFormatter.format(amount / BigInt(100));
  const cents = (amount % BigInt(100)).toString().padStart(2, "0");
  return `${whole}${decimalSeparator}${cents}`;
}

function formatAmountCents(amount: bigint | null): string {
  if (amount === null) {
    return "—";
  }

  const whole = amountFormatter.format(amount / BigInt(100));
  const cents = (amount % BigInt(100)).toString().padStart(2, "0");
  return `${whole}${decimalSeparator}${cents}`;
}

function getLocalDate(): string {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

function createInvoiceDraft(
  itemId: number,
  accountName: string,
  accountEmail: string,
): InvoiceDraft {
  return {
    serial: "0001",
    date: getLocalDate(),
    representative: accountName,
    issuerEmail: accountEmail,
    issuerLocation: "Caracas/Venezuela",
    actorName: "",
    actorPaymentMethod: "",
    actorId: "",
    companyName: "",
    registrationNumber: "",
    fiscalAddress: "",
    country: "",
    state: "",
    items: [{ id: itemId, description: "", quantity: "1.00", unitPrice: "0.00" }],
    series: [
      {
        id: itemId,
        name: "",
        concepts: [
          {
            id: itemId,
            character: "",
            description: "",
            quantity: "1.00",
            unitPrice: "0.00",
          },
        ],
      },
    ],
  };
}

function getDateLabel(value: string): string {
  if (!value) {
    return "";
  }

  return new Date(`${value}T00:00:00`).toLocaleDateString("es-VE");
}

function sanitizeFileNamePart(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export default function InvoiceBuilder({
  accountEmail,
  accountName,
  invoicePaymentDetails,
}: {
  accountEmail: string;
  accountName: string;
  invoicePaymentDetails: string[];
}) {
  const nextItemId = useRef(2);
  const [calculator, setCalculator] = useState<InvoiceCalculator | null>(null);
  const [calculatorError, setCalculatorError] = useState<string | null>(null);
  const [invoiceSaving, setInvoiceSaving] = useState(false);
  const [invoiceSaveErrors, setInvoiceSaveErrors] = useState<
    Record<InvoiceType, string | null>
  >({ client: null, actor: null });
  const invoiceRequestIds = useRef<Record<InvoiceType, string | null>>({
    client: null,
    actor: null,
  });
  const printInFlight = useRef(false);
  const [activeInvoiceType, setActiveInvoiceType] =
    useState<InvoiceType>("client");
  const [drafts, setDrafts] = useState<Record<InvoiceType, InvoiceDraft>>(
    () => ({
      client: createInvoiceDraft(0, accountName, accountEmail),
      actor: {
        ...createInvoiceDraft(1, accountName, accountEmail),
        actorPaymentMethod: "Binance",
      },
    }),
  );
  const draft = drafts[activeInvoiceType];
  const invoiceNumberPrefix = activeInvoiceType === "client" ? "CLI" : "ACT";
  const recipientLabel = activeInvoiceType === "client" ? "Cliente" : "Actor";
  const invoiceNumber = `${invoiceNumberPrefix}-${draft.serial.trim()}`;

  function updateDraft<Key extends keyof InvoiceDraft>(
    key: Key,
    value: InvoiceDraft[Key],
  ) {
    setDrafts((currentDrafts) => ({
      ...currentDrafts,
      [activeInvoiceType]: {
        ...currentDrafts[activeInvoiceType],
        [key]: value,
      },
    }));
  }

  useEffect(() => {
    let active = true;

    async function loadCalculator() {
      try {
        const response = await fetch("/invoice-calculator.wasm");
        if (!response.ok) {
          throw new Error(`No se pudo cargar el módulo de cálculo (${response.status}).`);
        }

        const { instance } = await WebAssembly.instantiate(
          await response.arrayBuffer(),
        );
        const memory = instance.exports.memory;
        const calculateLineCents =
          instance.exports.calculate_invoice_line_cents;
        const calculateTotalCents =
          instance.exports.calculate_invoice_total_cents;

        if (
          !(memory instanceof WebAssembly.Memory) ||
          typeof calculateLineCents !== "function" ||
          typeof calculateTotalCents !== "function"
        ) {
          throw new Error("El módulo de cálculo tiene un formato inesperado.");
        }

        const loadedCalculator: InvoiceCalculator = {
          memory,
          calculateLineCents:
            calculateLineCents as InvoiceCalculator["calculateLineCents"],
          calculateTotalCents:
            calculateTotalCents as InvoiceCalculator["calculateTotalCents"],
        };

        if (active) {
          setCalculator(loadedCalculator);
        }
      } catch (error) {
        if (active) {
          setCalculatorError(
            error instanceof Error
              ? error.message
              : "No se pudo iniciar el módulo de cálculo Rust/WASM.",
          );
        }
      }
    }

    void loadCalculator();
    return () => {
      active = false;
    };
  }, []);

  const calculationItems = useMemo<InvoiceItem[]>(
    () =>
      activeInvoiceType === "client"
        ? draft.items
        : draft.series.flatMap((series) =>
            series.concepts.map((concept) => ({
              ...concept,
              seriesName: series.name,
            })),
          ),
    [activeInvoiceType, draft.items, draft.series],
  );
  const actorSeriesComplete =
    activeInvoiceType !== "actor" ||
    (draft.series.length > 0 &&
      draft.series.every(
        (series) => series.name.trim() && series.concepts.length > 0,
      ));
  const parsedItems = useMemo(
    () => parseItems(calculationItems),
    [calculationItems],
  );
  const calculation = useMemo<CalculationResult>(() => {
    if (!calculator || !parsedItems) {
      return {
        lineTotals: calculationItems.map(() => null),
        totalCents: null,
        error: null,
      };
    }

    try {
      const lineTotals = parsedItems.map((item) =>
        calculator.calculateLineCents(
          item.quantityHundredths,
          item.unitPriceCents,
        ),
      );
      if (lineTotals.some((lineTotal) => lineTotal < BigInt(0))) {
        throw new RangeError("Un importe supera el rango admitido.");
      }

      const quantitiesPointer = 1024;
      const unitPricesPointer = quantitiesPointer + parsedItems.length * 8;
      const requiredBytes = unitPricesPointer + parsedItems.length * 8;
      const missingBytes = requiredBytes - calculator.memory.buffer.byteLength;
      if (missingBytes > 0) {
        calculator.memory.grow(Math.ceil(missingBytes / 65_536));
      }

      new BigUint64Array(
        calculator.memory.buffer,
        quantitiesPointer,
        parsedItems.length,
      ).set(parsedItems.map((item) => item.quantityHundredths));
      new BigUint64Array(
        calculator.memory.buffer,
        unitPricesPointer,
        parsedItems.length,
      ).set(parsedItems.map((item) => item.unitPriceCents));

      const totalCents = calculator.calculateTotalCents(
        quantitiesPointer,
        unitPricesPointer,
        parsedItems.length,
      );
      if (totalCents < BigInt(0)) {
        throw new RangeError(
          "El total supera el rango admitido o contiene demasiados conceptos.",
        );
      }

      return { lineTotals, totalCents, error: null };
    } catch (error) {
      return {
        lineTotals: calculationItems.map(() => null),
        totalCents: null,
        error:
          error instanceof Error
            ? error.message
            : "No se pudo calcular el total de la factura.",
      };
    }
  }, [calculator, calculationItems, parsedItems]);
  const formattedInvoiceTotal = formatAmountCents(calculation.totalCents);
  const invoiceTotalTextLength = `USD ${formattedInvoiceTotal}`.length;
  const invoiceTotalSizeClass =
    invoiceTotalTextLength > 28
      ? "extra-long"
      : invoiceTotalTextLength > 20
        ? "long"
        : invoiceTotalTextLength > 10
          ? "compact"
          : null;

  function updateItem(
    id: number,
    field: keyof Omit<InvoiceItem, "id">,
    value: string,
  ) {
    updateDraft(
      "items",
      draft.items.map((item) =>
        item.id === id ? { ...item, [field]: value } : item,
      ),
    );
  }

  function addItem() {
    if (draft.items.length >= 100) {
      return;
    }

    updateDraft("items", [
      ...draft.items,
      {
        id: nextItemId.current++,
        description: "",
        quantity: "1.00",
        unitPrice: "0.00",
      },
    ]);
  }

  function removeItem(id: number) {
    updateDraft(
      "items",
      draft.items.filter((item) => item.id !== id),
    );
  }

  function addSeries() {
    if (draft.series.length >= 100) {
      return;
    }

    const seriesId = nextItemId.current++;
    const conceptId = nextItemId.current++;
    updateDraft("series", [
      ...draft.series,
      {
        id: seriesId,
        name: "",
        concepts: [
          {
            id: conceptId,
            character: "",
            description: "",
            quantity: "1.00",
            unitPrice: "0.00",
          },
        ],
      },
    ]);
  }

  function updateSeriesName(seriesId: number, name: string) {
    updateDraft(
      "series",
      draft.series.map((series) =>
        series.id === seriesId ? { ...series, name } : series,
      ),
    );
  }

  function addActorConcept(seriesId: number) {
    const conceptCount = draft.series.reduce(
      (count, series) => count + series.concepts.length,
      0,
    );
    if (conceptCount >= 100) {
      return;
    }

    updateDraft(
      "series",
      draft.series.map((series) =>
        series.id === seriesId
          ? {
              ...series,
              concepts: [
                ...series.concepts,
                {
                  id: nextItemId.current++,
                  character: "",
                  description: "",
                  quantity: "1.00",
                  unitPrice: "0.00",
                },
              ],
            }
          : series,
      ),
    );
  }

  function updateActorConcept(
    seriesId: number,
    conceptId: number,
    field: "character" | "description" | "quantity" | "unitPrice",
    value: string,
  ) {
    updateDraft(
      "series",
      draft.series.map((series) =>
        series.id === seriesId
          ? {
              ...series,
              concepts: series.concepts.map((concept) =>
                concept.id === conceptId
                  ? { ...concept, [field]: value }
                  : concept,
              ),
            }
          : series,
      ),
    );
  }

  function removeActorConcept(seriesId: number, conceptId: number) {
    updateDraft(
      "series",
      draft.series.map((series) =>
        series.id === seriesId
          ? {
              ...series,
              concepts: series.concepts.filter(
                (concept) => concept.id !== conceptId,
              ),
            }
          : series,
      ),
    );
  }

  function removeSeries(seriesId: number) {
    updateDraft(
      "series",
      draft.series.filter((series) => series.id !== seriesId),
    );
  }

  const actorConceptCount = draft.series.reduce(
    (count, series) => count + series.concepts.length,
    0,
  );
  const actorConceptFieldsComplete = draft.series.every((series) =>
    series.concepts.every(
      (concept) => concept.character.trim() && concept.description.trim(),
    ),
  );
  const clientDescriptionsComplete = draft.items.every((item) =>
    item.description.trim(),
  );
  const validationMessage = !/^\d{1,12}$/.test(draft.serial.trim())
    ? "Ingresa un número de serie de hasta 12 dígitos."
    : !draft.date
      ? "Selecciona la fecha de emisión."
      : !draft.representative.trim()
        ? "Ingresa el nombre del representative."
        : !draft.issuerEmail.trim()
          ? "La cuenta no tiene un email asociado."
          : !draft.issuerLocation.trim()
            ? "Ingresa la ubicación del emisor."
        : activeInvoiceType === "actor" && !draft.actorName.trim()
          ? "Ingresa el nombre del actor."
            : activeInvoiceType === "actor" &&
                !draft.actorPaymentMethod.trim()
              ? "Ingresa el método de pago del actor."
              : activeInvoiceType === "actor" && !draft.actorId.trim()
                ? "Ingresa la cédula o ID del actor."
          : activeInvoiceType === "client" && !draft.companyName.trim()
            ? "Ingresa el nombre de la empresa."
            : activeInvoiceType === "client" &&
                !draft.registrationNumber.trim()
              ? "Ingresa el registration number."
              : activeInvoiceType === "client" &&
                  !draft.fiscalAddress.trim()
                ? "Ingresa la dirección fiscal."
                : activeInvoiceType === "client" && !draft.country.trim()
                  ? "Ingresa el país."
                  : activeInvoiceType === "client" && !draft.state.trim()
                    ? "Ingresa el estado."
                      : activeInvoiceType === "client" &&
                          draft.items.length === 0
                        ? "Añade al menos un concepto."
                    : activeInvoiceType === "actor" && !actorSeriesComplete
                      ? "Cada serie debe tener un nombre y al menos un concepto."
                      : activeInvoiceType === "actor" &&
                          !actorConceptFieldsComplete
                        ? "Completa el personaje y la descripción de cada concepto."
                        : activeInvoiceType === "client" &&
                            !clientDescriptionsComplete
                          ? "Completa la descripción de cada concepto."
                      : !parsedItems
                        ? "Ingresa cantidades positivas y precios válidos con hasta dos decimales."
                        : calculatorError
                          ? calculatorError
                          : !calculator
                            ? "El motor Rust/WASM todavía se está cargando."
                            : calculation.error;
  const canPrint =
    calculator !== null &&
    calculation.totalCents !== null &&
    validationMessage === null;

  async function saveAndPrint() {
    if (!canPrint || printInFlight.current) {
      return;
    }

    printInFlight.current = true;
    setInvoiceSaving(true);
    setInvoiceSaveErrors((current) => ({
      ...current,
      [activeInvoiceType]: null,
    }));

    const requestId =
      invoiceRequestIds.current[activeInvoiceType] ?? crypto.randomUUID();
    invoiceRequestIds.current[activeInvoiceType] = requestId;

    const common = {
      requestId,
      invoiceNumber,
      date: draft.date,
      issuer: {
        representative: draft.representative,
        location: draft.issuerLocation,
      },
    };
    const request: InvoiceSaveRequest =
      activeInvoiceType === "client"
        ? {
            ...common,
            type: "client",
            recipient: {
              companyName: draft.companyName,
              registrationNumber: draft.registrationNumber,
              fiscalAddress: draft.fiscalAddress,
              country: draft.country,
              state: draft.state,
            },
            items: draft.items.map(({ description, quantity, unitPrice }) => ({
              description,
              quantity,
              unitPrice,
            })),
          }
        : {
            ...common,
            type: "actor",
            recipient: {
              name: draft.actorName,
              paymentMethod: draft.actorPaymentMethod,
              id: draft.actorId,
            },
            series: draft.series.map((series) => ({
              name: series.name,
              concepts: series.concepts.map(
                ({ character, description, quantity, unitPrice }) => ({
                  character,
                  description,
                  quantity,
                  unitPrice,
                }),
              ),
            })),
          };

    try {
      const result = await saveInvoice(request);
      if (!result.ok) {
        setInvoiceSaveErrors((current) => ({
          ...current,
          [activeInvoiceType]: result.message,
        }));
        return;
      }

      const originalTitle = document.title;
      {
        const customerName =
          activeInvoiceType === "client" ? draft.companyName : draft.actorName;
        const safeCustomerName =
          sanitizeFileNamePart(customerName) ||
          (activeInvoiceType === "client" ? "cliente" : "actor");
        const fileInvoiceNumber =
          sanitizeFileNamePart(invoiceNumber) || "sin_numero";
        document.title = `factura_${safeCustomerName}_${fileInvoiceNumber}`;
      }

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
    } catch {
      setInvoiceSaveErrors((current) => ({
        ...current,
        [activeInvoiceType]:
          "No se pudo guardar la factura; no se abrió el diálogo de impresión.",
      }));
    } finally {
      printInFlight.current = false;
      setInvoiceSaving(false);
    }
  }

  return (
    <>
      <div className="invoice-editor grid gap-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Generar factura</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">
              Crea una factura manual. Los importes se redondean a dos decimales;
              no se calculan impuestos.
            </p>
          </div>
          <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text-muted)]">
            {calculator
              ? "Cálculo Rust/WASM listo"
              : calculatorError
                ? "Error en el cálculo"
                : "Cargando cálculo Rust/WASM…"}
          </span>
        </div>

        <div
          aria-label="Versión de factura"
          className="flex w-full max-w-[420px] flex-row gap-2 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-1"
          role="group"
        >
          {(["client", "actor"] as const).map((type) => {
            const isActive = type === activeInvoiceType;
            const label = type === "client" ? "Cliente" : "Actor";

            return (
              <button
                aria-pressed={isActive}
                className={`min-h-10 min-w-0 flex-1 rounded-md px-4 text-sm font-medium transition ${
                  isActive
                    ? "bg-[var(--accent)] text-white shadow-sm"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-white"
                }`}
                key={type}
                onClick={() => setActiveInvoiceType(type)}
                type="button"
              >
                {label}
              </button>
            );
          })}
        </div>

        <p className="-mt-4 text-xs text-[var(--text-muted)]">
          Series independientes: CLI para clientes y ACT para actores. Los
          borradores se mantienen separados mientras esta página está abierta.
        </p>

        {calculatorError ? (
          <p
            className="rounded-md border border-[#c01c28]/50 bg-[#c01c28]/10 px-3 py-2 text-sm text-[#ffb4ab]"
            role="alert"
          >
            {calculatorError}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Número de factura
            <span className="mt-1 flex h-10 w-full items-center overflow-hidden rounded-md border border-[var(--border)] bg-[var(--window-bg)] px-4 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/30">
              <span className="text-sm text-[var(--text-muted)]">
                {invoiceNumberPrefix}-
              </span>
              <input
                aria-label={`Número de serie para ${recipientLabel.toLowerCase()}`}
                className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm text-[var(--text)] outline-none"
                inputMode="numeric"
                maxLength={12}
                onChange={(event) => updateDraft("serial", event.target.value)}
                pattern="[0-9]{1,12}"
                required
                value={draft.serial}
              />
            </span>
          </label>
          <label className="text-sm font-medium">
            Fecha de emisión
            <input
              className={inputClass}
              onChange={(event) => updateDraft("date", event.target.value)}
              required
              type="date"
              value={draft.date}
            />
          </label>
          <section
            aria-label="Datos del representante"
            className="grid gap-4 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-4 sm:col-span-2"
          >
            <label className="text-sm font-medium">
              Representative
              <input
                className={inputClass}
                maxLength={120}
                onChange={(event) =>
                  updateDraft("representative", event.target.value)
                }
                placeholder="Nombre del representante"
                required
                value={draft.representative}
              />
            </label>
            <label className="text-sm font-medium">
              Email
              <input
                className={`${inputClass} read-only:cursor-default read-only:opacity-80`}
                readOnly
                required
                type="email"
                value={draft.issuerEmail}
              />
            </label>
            <label className="text-sm font-medium">
              Location
              <input
                className={inputClass}
                maxLength={160}
                onChange={(event) =>
                  updateDraft("issuerLocation", event.target.value)
                }
                required
                value={draft.issuerLocation}
              />
            </label>
          </section>
          {activeInvoiceType === "client" ? (
            <section
              aria-labelledby="bill-to-title"
              className="grid gap-4 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-4 sm:col-span-2 sm:grid-cols-2"
            >
              <h3
                className="text-base font-semibold sm:col-span-2"
                id="bill-to-title"
              >
                Bill to:
              </h3>
              <label className="text-sm font-medium">
                Nombre de la empresa
                <input
                  className={inputClass}
                  maxLength={160}
                  onChange={(event) =>
                    updateDraft("companyName", event.target.value)
                  }
                  placeholder="Nombre legal de la empresa"
                  required
                  value={draft.companyName}
                />
              </label>
              <label className="text-sm font-medium">
                Registration number
                <input
                  className={inputClass}
                  maxLength={80}
                  onChange={(event) =>
                    updateDraft("registrationNumber", event.target.value)
                  }
                  placeholder="Número de registro"
                  required
                  value={draft.registrationNumber}
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                Dirección fiscal
                <input
                  className={inputClass}
                  maxLength={240}
                  onChange={(event) =>
                    updateDraft("fiscalAddress", event.target.value)
                  }
                  placeholder="Dirección fiscal completa"
                  required
                  value={draft.fiscalAddress}
                />
              </label>
              <label className="text-sm font-medium">
                País
                <input
                  className={inputClass}
                  maxLength={100}
                  onChange={(event) => updateDraft("country", event.target.value)}
                  placeholder="País"
                  required
                  value={draft.country}
                />
              </label>
              <label className="text-sm font-medium">
                Estado
                <input
                  className={inputClass}
                  maxLength={100}
                  onChange={(event) => updateDraft("state", event.target.value)}
                  placeholder="Estado o provincia"
                  required
                  value={draft.state}
                />
              </label>
            </section>
          ) : (
            <section
              aria-labelledby="actor-bill-to-title"
              className="grid gap-4 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-4 sm:col-span-2 sm:grid-cols-2"
            >
              <h3
                className="text-base font-semibold sm:col-span-2"
                id="actor-bill-to-title"
              >
                Bill to:
              </h3>
              <label className="text-sm font-medium">
                Nombre del actor
                <input
                  className={inputClass}
                  maxLength={160}
                  onChange={(event) =>
                    updateDraft("actorName", event.target.value)
                  }
                  placeholder="Nombre del actor"
                  required
                  value={draft.actorName}
                />
              </label>
              <label className="text-sm font-medium">
                Método de pago
                <select
                  className={inputClass}
                  onChange={(event) =>
                    updateDraft("actorPaymentMethod", event.target.value)
                  }
                  required
                  value={draft.actorPaymentMethod}
                >
                  <option disabled value="">
                    Selecciona un método de pago
                  </option>
                  <option value="Pago Móvil">Pago Móvil</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Binance">Binance</option>
                  <option value="PayPal">PayPal</option>
                </select>
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                Cédula / ID del actor
                <input
                  className={inputClass}
                  inputMode="numeric"
                  maxLength={80}
                  onChange={(event) =>
                    updateDraft(
                      "actorId",
                      event.target.value.replace(/\D/g, ""),
                    )
                  }
                  pattern="[0-9]*"
                  placeholder="Cédula o documento de identidad"
                  required
                  value={draft.actorId}
                />
              </label>
            </section>
          )}
        </div>

        <section aria-labelledby="invoice-items-title" className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold" id="invoice-items-title">
              Conceptos
            </h3>
            {activeInvoiceType === "client" ? (
              <button
                className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-medium transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={draft.items.length >= 100}
                onClick={addItem}
                type="button"
              >
                Añadir concepto
              </button>
            ) : (
              <button
                className="rounded-md border border-[var(--border)] px-3 py-2 text-sm font-medium transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={draft.series.length >= 100}
                onClick={addSeries}
                type="button"
              >
                Añadir serie
              </button>
            )}
          </div>

          {activeInvoiceType === "client" ? (
            <>
              {draft.items.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--text-muted)]">
                  Aún no hay conceptos. Añade uno para empezar.
                </p>
              ) : null}

              {draft.items.map((item, index) => (
                <div
                  className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-3 sm:grid-cols-[minmax(0,2fr)_minmax(90px,0.7fr)_minmax(115px,0.9fr)_minmax(115px,0.9fr)_auto] sm:items-end"
                  key={item.id}
                >
                  <label className="text-xs font-medium text-[var(--text-muted)]">
                    Descripción
                    <input
                      className={inputClass}
                      maxLength={200}
                      onChange={(event) =>
                        updateItem(item.id, "description", event.target.value)
                      }
                      placeholder="Descripción del producto o servicio"
                      value={item.description}
                    />
                  </label>
                  <label className="text-xs font-medium text-[var(--text-muted)]">
                    Cantidad
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      maxLength={17}
                      onChange={(event) =>
                        updateItem(
                          item.id,
                          "quantity",
                          sanitizeDecimalInput(event.target.value),
                        )
                      }
                      placeholder="1.00"
                      value={item.quantity}
                    />
                  </label>
                  <label className="text-xs font-medium text-[var(--text-muted)]">
                    Precio unitario
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      maxLength={17}
                      onChange={(event) =>
                        updateItem(
                          item.id,
                          "unitPrice",
                          sanitizeDecimalInput(event.target.value),
                        )
                      }
                      placeholder="0.00"
                      value={item.unitPrice}
                    />
                  </label>
                  <div className="text-xs text-[var(--text-muted)]">
                    Importe
                    <p className="mt-1 flex h-10 items-center text-sm font-semibold text-[var(--text)]">
                      {formatCents(calculation.lineTotals[index] ?? null)}
                    </p>
                  </div>
                  <button
                    aria-label={`Eliminar concepto ${index + 1}`}
                    className="h-10 rounded-md px-3 text-sm text-[var(--text-muted)] transition hover:bg-[#c01c28]/15 hover:text-[#ffb4ab]"
                    onClick={() => removeItem(item.id)}
                    type="button"
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </>
          ) : (
            <>
              {draft.series.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--text-muted)]">
                  Aún no hay series. Añade una para comenzar.
                </p>
              ) : null}

              {draft.series.map((series) => (
                <section
                  aria-label={`Serie ${series.name || "sin nombre"}`}
                  className="grid gap-4 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-4"
                  key={series.id}
                >
                  <div className="flex items-end gap-3">
                    <label className="flex-1 text-sm font-medium">
                      Serie
                      <input
                        className={inputClass}
                        maxLength={160}
                        onChange={(event) =>
                          updateSeriesName(series.id, event.target.value)
                        }
                        placeholder="Nombre de la serie"
                        value={series.name}
                      />
                    </label>
                    <button
                      aria-label={`Eliminar serie ${series.name || ""}`}
                      className="mb-0.5 h-10 rounded-md px-3 text-sm text-[var(--text-muted)] transition hover:bg-[#c01c28]/15 hover:text-[#ffb4ab]"
                      onClick={() => removeSeries(series.id)}
                      type="button"
                    >
                      Quitar serie
                    </button>
                  </div>

                  {series.concepts.map((concept) => {
                    const lineIndex = calculationItems.findIndex(
                      (item) => item.id === concept.id,
                    );

                    return (
                      <div className="overflow-x-auto" key={concept.id}>
                        <div
                          className="grid min-w-[880px] gap-3 rounded-md border border-[var(--border)] p-3"
                          style={{
                            gridTemplateColumns:
                              "minmax(120px, 0.8fr) minmax(180px, 1.5fr) minmax(90px, 0.55fr) minmax(130px, 0.8fr) minmax(120px, 0.8fr) auto",
                          }}
                        >
                          <label className="text-xs font-medium text-[var(--text-muted)]">
                            Personaje
                            <input
                              className={inputClass}
                              maxLength={160}
                              onChange={(event) =>
                                updateActorConcept(
                                  series.id,
                                  concept.id,
                                  "character",
                                  event.target.value,
                                )
                              }
                              placeholder="Nombre del personaje"
                              value={concept.character}
                            />
                          </label>
                          <label className="text-xs font-medium text-[var(--text-muted)]">
                            Descripción
                            <input
                              className={inputClass}
                              maxLength={200}
                              onChange={(event) =>
                                updateActorConcept(
                                  series.id,
                                  concept.id,
                                  "description",
                                  event.target.value,
                                )
                              }
                              placeholder="Descripción del concepto"
                              value={concept.description}
                            />
                          </label>
                          <label className="text-xs font-medium text-[var(--text-muted)]">
                            Cantidad
                            <input
                              className={inputClass}
                              inputMode="decimal"
                              maxLength={17}
                              onChange={(event) =>
                                updateActorConcept(
                                  series.id,
                                  concept.id,
                                  "quantity",
                                  sanitizeDecimalInput(event.target.value),
                                )
                              }
                              placeholder="1.00"
                              value={concept.quantity}
                            />
                          </label>
                          <label className="text-xs font-medium text-[var(--text-muted)]">
                            Precio unitario
                            <input
                              className={inputClass}
                              inputMode="decimal"
                              maxLength={17}
                              onChange={(event) =>
                                updateActorConcept(
                                  series.id,
                                  concept.id,
                                  "unitPrice",
                                  sanitizeDecimalInput(event.target.value),
                                )
                              }
                              placeholder="0.00"
                              value={concept.unitPrice}
                            />
                          </label>
                          <div className="text-xs text-[var(--text-muted)]">
                            Importe
                            <p className="mt-1 flex h-10 items-center text-sm font-semibold text-[var(--text)]">
                              {formatCents(
                                calculation.lineTotals[lineIndex] ?? null,
                              )}
                            </p>
                          </div>
                          <button
                            aria-label={`Eliminar concepto de ${series.name || "serie"}`}
                            className="h-10 self-end rounded-md px-3 text-sm text-[var(--text-muted)] transition hover:bg-[#c01c28]/15 hover:text-[#ffb4ab]"
                            onClick={() =>
                              removeActorConcept(series.id, concept.id)
                            }
                            type="button"
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <button
                    className="justify-self-start rounded-md border border-[var(--border)] px-3 py-2 text-sm font-medium transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={actorConceptCount >= 100}
                    onClick={() => addActorConcept(series.id)}
                    type="button"
                  >
                    Añadir concepto
                  </button>
                </section>
              ))}
            </>
          )}
        </section>

        <section
          aria-label="Resumen de importes"
          className="grid gap-4 rounded-lg border border-[var(--border)] bg-[var(--window-bg)] p-4 sm:grid-cols-[1fr_auto]"
        >
          <div className="grid content-center gap-2 text-sm">
            <div className="flex justify-between gap-6">
              <span className="text-[var(--text-muted)]">Subtotal</span>
              <span>{formatCents(calculation.totalCents)}</span>
            </div>
            <div className="flex justify-between gap-6">
              <span className="text-[var(--text-muted)]">Impuestos</span>
              <span>No calculados</span>
            </div>
          </div>
          <div className="border-t border-[var(--border)] pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Total
            </p>
            <p className="mt-1 text-2xl font-semibold">
              {formatCents(calculation.totalCents)}
            </p>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-xs leading-5 text-[var(--text-muted)]">
            La factura se guarda en MongoDB antes de abrir el diálogo de
            impresión.
            {validationMessage ? ` ${validationMessage}` : ""}
          </p>
          <button
            className="rounded-md bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!canPrint || invoiceSaving}
            onClick={saveAndPrint}
            type="button"
          >
            {invoiceSaving ? "Guardando factura…" : "Imprimir factura"}
          </button>
        </div>
        {invoiceSaveErrors[activeInvoiceType] ? (
          <p
            className="rounded-md border border-[#c01c28]/50 bg-[#c01c28]/10 px-3 py-2 text-sm text-[#ffb4ab]"
            role="alert"
          >
            {invoiceSaveErrors[activeInvoiceType]}
          </p>
        ) : null}
      </div>

      <article
        aria-hidden="true"
        className={`invoice-print invoice-print--${activeInvoiceType}`}
      >
        {activeInvoiceType === "client" ? (
          <>
            <header className="invoice-print-header invoice-print-client-header">
              <Image
                alt="Astral Audiolab"
                className="invoice-print-client-logo"
                height={442}
                loading="eager"
                src="/astral-audiolab-logo-white.png"
                unoptimized
                width={1062}
              />
              <div className="invoice-print-client-number">
                <p>INVOICE NO.</p>
                <strong>{invoiceNumber}</strong>
              </div>
            </header>

            <div className="invoice-print-parties invoice-print-client-parties">
              <section className="invoice-print-client-card">
                <h2>
                  Bill To: <span>{draft.companyName}</span>
                </h2>
                <p>
                  <strong>Registration Number:</strong>{" "}
                  {draft.registrationNumber}
                </p>
                <p>
                  <strong>Address:</strong> {draft.fiscalAddress}
                </p>
                <p>
                  <strong>Location:</strong> {draft.state}, {draft.country}
                </p>
              </section>
              <section className="invoice-print-client-card invoice-print-client-issuer">
                <p>
                  <strong>Representative:</strong> {draft.representative}
                </p>
                <p>
                  <strong>Email:</strong> {draft.issuerEmail}
                </p>
                <p>
                  <strong>Location:</strong> {draft.issuerLocation}
                </p>
                <p>
                  <strong>Date:</strong> {getDateLabel(draft.date)}
                </p>
              </section>
            </div>

            <div className="invoice-print-client-table-heading">
              <span>Description</span>
              <span>QTN</span>
              <span>Unite Price (USD)</span>
              <span>Total (USD)</span>
            </div>
            <div className="invoice-print-client-table-wrap">
              <table className="invoice-print-client-table">
                <tbody>
                  {calculationItems.map((item, index) => (
                    <tr key={item.id}>
                      <td>{item.description}</td>
                      <td>{item.quantity}</td>
                      <td>
                        {formatAmountCents(parseTwoDecimals(item.unitPrice))}
                      </td>
                      <td>
                        {formatAmountCents(
                          calculation.lineTotals[index] ?? null,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="invoice-print-client-footer">
              {invoicePaymentDetails.length > 0 ? (
                <section className="invoice-print-client-payment">
                  <h2>PAYMENT METHOD</h2>
                  {invoicePaymentDetails.map((detail, index) => (
                    <p key={`${index}-${detail}`}>{detail}</p>
                  ))}
                </section>
              ) : null}
              <strong
                className={`invoice-print-client-total${invoiceTotalSizeClass ? ` invoice-print-client-total--${invoiceTotalSizeClass}` : ""}`}
              >
                USD {formattedInvoiceTotal}
              </strong>
            </div>
          </>
        ) : (
          <>
            <header className="invoice-print-header invoice-print-actor-header">
              <Image
                alt="Astral Audiolab"
                className="invoice-print-actor-logo"
                height={442}
                loading="eager"
                src="/astral-audiolab-logo-white.png"
                unoptimized
                width={1062}
              />
              <div className="invoice-print-actor-number">
                <p>INVOICE NO.</p>
                <strong>{invoiceNumber}</strong>
              </div>
            </header>

            <div className="invoice-print-parties invoice-print-actor-parties">
              <section className="invoice-print-actor-card">
                <h2>
                  Bill To: <span>{draft.actorName}</span>
                </h2>
                <p>
                  <strong>Payment Method:</strong> {draft.actorPaymentMethod}
                </p>
                <p>
                  <strong>ID:</strong> {draft.actorId}
                </p>
              </section>
              <section className="invoice-print-actor-card invoice-print-actor-issuer">
                <p>
                  <strong>Representative:</strong> {draft.representative}
                </p>
                <p>
                  <strong>Email:</strong> {draft.issuerEmail}
                </p>
                <p>
                  <strong>Location:</strong> {draft.issuerLocation}
                </p>
                <p>
                  <strong>Date:</strong> {getDateLabel(draft.date)}
                </p>
              </section>
            </div>

            <div className="invoice-print-actor-table-heading">
              <span>Series</span>
              <span>Character</span>
              <span>Description</span>
              <span>QTN</span>
              <span>Unit Price (USD)</span>
              <span>Total (USD)</span>
            </div>
            <div className="invoice-print-actor-table-wrap">
              <table className="invoice-print-actor-table">
                <tbody>
                  {calculationItems.map((item, index) => (
                    <tr key={item.id}>
                      <td>{item.seriesName}</td>
                      <td>{item.character}</td>
                      <td>{item.description}</td>
                      <td>{item.quantity}</td>
                      <td>
                        {formatAmountCents(parseTwoDecimals(item.unitPrice))}
                      </td>
                      <td>
                        {formatAmountCents(
                          calculation.lineTotals[index] ?? null,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="invoice-print-actor-footer">
              <strong
                className={`invoice-print-actor-total${invoiceTotalSizeClass ? ` invoice-print-actor-total--${invoiceTotalSizeClass}` : ""}`}
              >
                USD {formattedInvoiceTotal}
              </strong>
            </div>
          </>
        )}
      </article>
    </>
  );
}
