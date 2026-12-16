import "server-only";

import { createHash, randomUUID } from "node:crypto";
import {
  Decimal128,
  MongoServerError,
  type Collection,
  type Document,
} from "mongodb";
import { getMongoDatabase } from "@/lib/mongodb";
import type {
  InvoiceSaveLine,
  InvoiceSaveRequest,
} from "./invoice-types";
import type {
  InvoiceHistoryInvoice,
  InvoiceHistoryLine,
  InvoiceHistoryType,
} from "./invoice-history-types";

const maximumUnsignedValue = BigInt("18446744073709551615");
const maximumProduct = BigInt("340282366920938463463374607431768211455");
const maximumSignedValue = BigInt("9223372036854775807");
const decimalPattern = /^(\d{1,14})(?:[.,](\d{0,2}))?$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ValidatedLine = {
  character?: string;
  description: string;
  quantity: string;
  unitPrice: string;
};

type ComputedLine = {
  quantity: Decimal128;
  unitPrice: Decimal128;
  amount: Decimal128;
  amountCents: bigint;
};

type InvoiceDocument = Document & { _id: string };

type StoredInvoiceLine = Document & {
  character?: string;
  description: string;
  quantity: Decimal128 | string;
  unitPrice: Decimal128 | string;
  amount: Decimal128 | string;
};

type StoredInvoiceBase = Document & {
  invoiceNumber: string;
  date: string;
  issuer: {
    representative: string;
    email: string;
    location: string;
  };
  total: Decimal128 | string;
  createdAt: Date;
};

type StoredClientInvoice = StoredInvoiceBase & {
  recipient: {
    companyName: string;
    registrationNumber: string;
    fiscalAddress: string;
    country: string;
    state: string;
  };
  items: StoredInvoiceLine[];
};

type StoredActorInvoice = StoredInvoiceBase & {
  recipient: {
    name: string;
    paymentMethod: string;
    id: string;
  };
  series: Array<{
    name: string;
    concepts: StoredInvoiceLine[];
  }>;
};

export class InvoiceNumberConflictError extends Error {
  constructor() {
    super("Invoice number is already in use.");
    this.name = "InvoiceNumberConflictError";
  }
}

export class InvoiceContentConflictError extends Error {
  constructor() {
    super("This saved invoice was changed.");
    this.name = "InvoiceContentConflictError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(
  value: unknown,
  label: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid ${label}.`);
  }

  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error(`Invalid ${label}.`);
  }

  return normalized;
}

function parseTwoDecimals(value: string, label: string): bigint {
  const match = decimalPattern.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid ${label}.`);
  }

  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  const minorUnits = whole * BigInt(100) + fraction;
  if (minorUnits > maximumUnsignedValue) {
    throw new Error(`${label} is outside the supported range.`);
  }

  return minorUnits;
}

function toDecimalString(minorUnits: bigint): string {
  return `${minorUnits / BigInt(100)}.${(minorUnits % BigInt(100))
    .toString()
    .padStart(2, "0")}`;
}

function validateLine(value: unknown, index: number): ValidatedLine {
  if (!isRecord(value)) {
    throw new Error(`Invalid invoice line ${index + 1}.`);
  }

  const line: ValidatedLine = {
    description: requiredString(value.description, "line description", 200),
    quantity: requiredString(value.quantity, "quantity", 17),
    unitPrice: requiredString(value.unitPrice, "unit price", 17),
  };
  if (value.character !== undefined) {
    line.character = requiredString(value.character, "character", 160);
  }

  return line;
}

function validateInvoiceRequest(value: unknown): InvoiceSaveRequest {
  if (!isRecord(value)) {
    throw new Error("Invalid invoice.");
  }

  const requestId = requiredString(value.requestId, "request id", 36);
  if (!uuidPattern.test(requestId)) {
    throw new Error("Invalid request id.");
  }

  const type = value.type;
  if (type !== "client" && type !== "actor") {
    throw new Error("Invalid invoice type.");
  }

  const invoiceNumber = requiredString(value.invoiceNumber, "invoice number", 16);
  const expectedPrefix = type === "client" ? "CLI" : "ACT";
  if (!new RegExp(`^${expectedPrefix}-\\d{1,12}$`).test(invoiceNumber)) {
    throw new Error("Invalid invoice number.");
  }

  const date = requiredString(value.date, "invoice date", 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)) ||
    new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date
  ) {
    throw new Error("Invalid invoice date.");
  }

  if (!isRecord(value.issuer)) {
    throw new Error("Invalid issuer.");
  }
  const issuer = {
    representative: requiredString(
      value.issuer.representative,
      "representative",
      120,
    ),
    location: requiredString(value.issuer.location, "issuer location", 160),
  };

  if (!isRecord(value.recipient)) {
    throw new Error("Invalid recipient.");
  }

  if (type === "client") {
    if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > 100) {
      throw new Error("A client invoice must have between 1 and 100 lines.");
    }

    return {
      requestId,
      type,
      invoiceNumber,
      date,
      issuer,
      recipient: {
        companyName: requiredString(
          value.recipient.companyName,
          "company name",
          160,
        ),
        registrationNumber: requiredString(
          value.recipient.registrationNumber,
          "registration number",
          80,
        ),
        fiscalAddress: requiredString(
          value.recipient.fiscalAddress,
          "fiscal address",
          240,
        ),
        country: requiredString(value.recipient.country, "country", 100),
        state: requiredString(value.recipient.state, "state", 100),
      },
      items: value.items.map((line, index) => validateLine(line, index)),
    };
  }

  if (
    !Array.isArray(value.series) ||
    value.series.length < 1 ||
    value.series.length > 100
  ) {
    throw new Error("An actor invoice must have between 1 and 100 series.");
  }

  let conceptCount = 0;
  const series = value.series.map((entry, seriesIndex) => {
    if (!isRecord(entry) || !Array.isArray(entry.concepts)) {
      throw new Error(`Invalid series ${seriesIndex + 1}.`);
    }
    if (entry.concepts.length < 1) {
      throw new Error("Each series must have at least one concept.");
    }

    conceptCount += entry.concepts.length;
    if (conceptCount > 100) {
      throw new Error("An actor invoice cannot have more than 100 concepts.");
    }

    return {
      name: requiredString(entry.name, "series name", 160),
      concepts: entry.concepts.map((line, index) => {
        const validated = validateLine(line, index);
        if (!validated.character) {
          throw new Error("Every actor concept requires a character.");
        }
        return validated;
      }),
    };
  });

  const actorId = requiredString(value.recipient.id, "actor ID", 80);
  if (!/^\d+$/.test(actorId)) {
    throw new Error("Actor ID must contain only digits.");
  }

  return {
    requestId,
    type,
    invoiceNumber,
    date,
    issuer,
    recipient: {
      name: requiredString(value.recipient.name, "actor name", 160),
      paymentMethod: requiredString(
        value.recipient.paymentMethod,
        "payment method",
        120,
      ),
      id: actorId,
    },
    series,
  };
}

function computeLine(line: InvoiceSaveLine): ComputedLine {
  const quantityHundredths = parseTwoDecimals(line.quantity, "quantity");
  if (quantityHundredths === BigInt(0)) {
    throw new Error("Quantity must be greater than zero.");
  }
  const unitPriceCents = parseTwoDecimals(line.unitPrice, "unit price");
  const product = quantityHundredths * unitPriceCents;
  if (product > maximumProduct - BigInt(50)) {
    throw new Error("Line amount is outside the supported range.");
  }

  const amountCents = (product + BigInt(50)) / BigInt(100);
  if (amountCents > maximumSignedValue) {
    throw new Error("Line amount is outside the supported range.");
  }

  return {
    quantity: Decimal128.fromString(toDecimalString(quantityHundredths)),
    unitPrice: Decimal128.fromString(toDecimalString(unitPriceCents)),
    amount: Decimal128.fromString(toDecimalString(amountCents)),
    amountCents,
  };
}

function safeDecimal(value: bigint): Decimal128 {
  return Decimal128.fromString(toDecimalString(value));
}

function isSameRequest(
  existing: Document | null,
  requestId: string,
  fingerprint: string,
): boolean {
  return (
    existing?.requestId === requestId &&
    existing?.requestFingerprint === fingerprint
  );
}

async function findExistingInvoice(
  collection: Collection<InvoiceDocument>,
  invoiceNumber: string,
) {
  return collection.findOne(
    { invoiceNumber },
    { projection: { requestId: 1, requestFingerprint: 1 } },
  );
}

function serializeInvoiceLine(line: StoredInvoiceLine): InvoiceHistoryLine {
  return {
    ...(line.character ? { character: line.character } : {}),
    description: line.description,
    quantity: line.quantity.toString(),
    unitPrice: line.unitPrice.toString(),
    amount: line.amount.toString(),
  };
}

function serializeInvoiceBase(invoice: StoredInvoiceBase) {
  if (!(invoice.createdAt instanceof Date) || Number.isNaN(invoice.createdAt.getTime())) {
    throw new Error(`Invoice ${invoice.invoiceNumber} has an invalid creation date.`);
  }

  return {
    invoiceNumber: invoice.invoiceNumber,
    date: invoice.date,
    issuer: invoice.issuer,
    total: invoice.total.toString(),
    createdAt: invoice.createdAt.toISOString(),
  };
}

export async function loadInvoiceHistory(
  type: InvoiceHistoryType,
): Promise<InvoiceHistoryInvoice[]> {
  const database = await getMongoDatabase();
  const projection = {
    _id: 0,
    invoiceNumber: 1,
    date: 1,
    issuer: 1,
    recipient: 1,
    items: 1,
    series: 1,
    total: 1,
    createdAt: 1,
  } as const;

  if (type === "client") {
    const invoices = await database
      .collection<StoredClientInvoice>("Clients")
      .find({}, { projection })
      .sort({ date: -1, createdAt: -1 })
      .toArray();

    return invoices.map((invoice) => ({
      ...serializeInvoiceBase(invoice),
      type,
      recipient: invoice.recipient,
      items: invoice.items.map(serializeInvoiceLine),
    }));
  }

  const invoices = await database
    .collection<StoredActorInvoice>("Actors")
    .find({}, { projection })
    .sort({ date: -1, createdAt: -1 })
    .toArray();

  return invoices.map((invoice) => ({
    ...serializeInvoiceBase(invoice),
    type,
    recipient: invoice.recipient,
    series: invoice.series.map((series) => ({
      name: series.name,
      concepts: series.concepts.map(serializeInvoiceLine),
    })),
  }));
}

export async function persistInvoice(
  untrustedRequest: unknown,
  authorizedEmail: string,
): Promise<void> {
  const request = validateInvoiceRequest(untrustedRequest);
  const email = requiredString(authorizedEmail, "account email", 254).toLowerCase();
  const requestFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        ...request,
        issuerEmail: email,
      }),
    )
    .digest("hex");

  const database = await getMongoDatabase();
  const collection = database.collection<InvoiceDocument>(
    request.type === "client" ? "Clients" : "Actors",
  );
  await collection.createIndex({ invoiceNumber: 1 }, { unique: true });
  const existing = await findExistingInvoice(collection, request.invoiceNumber);
  if (existing) {
    if (isSameRequest(existing, request.requestId, requestFingerprint)) {
      return;
    }
    if (existing.requestId === request.requestId) {
      throw new InvoiceContentConflictError();
    }
    throw new InvoiceNumberConflictError();
  }

  const prepareLine = (line: InvoiceSaveLine) => {
    const computed = computeLine(line);
    return {
      stored: {
        ...(line.character ? { character: line.character } : {}),
        description: line.description,
        quantity: computed.quantity,
        unitPrice: computed.unitPrice,
        amount: computed.amount,
      },
      amountCents: computed.amountCents,
    };
  };

  let subtotalCents = BigInt(0);
  let storedItems:
    | Array<ReturnType<typeof prepareLine>["stored"]>
    | undefined;
  let storedSeries:
    | Array<{
        name: string;
        concepts: Array<ReturnType<typeof prepareLine>["stored"]>;
      }>
    | undefined;

  if (request.type === "client") {
    const preparedItems = request.items.map(prepareLine);
    subtotalCents = preparedItems.reduce(
      (total, line) => total + line.amountCents,
      subtotalCents,
    );
    storedItems = preparedItems.map((line) => line.stored);
  } else {
    const preparedSeries = request.series.map((series) => ({
      name: series.name,
      concepts: series.concepts.map(prepareLine),
    }));
    subtotalCents = preparedSeries
      .flatMap((series) => series.concepts)
      .reduce(
        (total, line) => total + line.amountCents,
        subtotalCents,
      );
    storedSeries = preparedSeries.map((series) => ({
      name: series.name,
      concepts: series.concepts.map((line) => line.stored),
    }));
  }

  if (subtotalCents > maximumSignedValue) {
    throw new Error("Invoice total is outside the supported range.");
  }

  const document: InvoiceDocument = {
    _id: randomUUID(),
    schemaVersion: 1,
    requestId: request.requestId,
    requestFingerprint,
    type: request.type,
    invoiceNumber: request.invoiceNumber,
    date: request.date,
    issuer: {
      ...request.issuer,
      email,
    },
    recipient: request.recipient,
    ...(storedItems ? { items: storedItems } : {}),
    ...(storedSeries ? { series: storedSeries } : {}),
    currency: "USD",
    subtotal: safeDecimal(subtotalCents),
    tax: Decimal128.fromString("0.00"),
    total: safeDecimal(subtotalCents),
    createdAt: new Date(),
    createdBy: email,
  };

  try {
    await collection.insertOne(document);
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) {
      throw error;
    }

    const racedInvoice = await findExistingInvoice(
      collection,
      request.invoiceNumber,
    );
    if (!racedInvoice) {
      throw error;
    }
    if (isSameRequest(racedInvoice, request.requestId, requestFingerprint)) {
      return;
    }
    if (racedInvoice?.requestId === request.requestId) {
      throw new InvoiceContentConflictError();
    }
    throw new InvoiceNumberConflictError();
  }
}
