"use server";

import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-auth";
import { MongoConfigurationError } from "@/lib/mongodb";
import {
  InvoiceContentConflictError,
  InvoiceNumberConflictError,
  loadInvoiceHistory,
  persistInvoice,
} from "./invoice-store";
import type {
  InvoiceHistoryResult,
  InvoiceHistoryType,
} from "./invoice-history-types";
import type {
  InvoiceSaveRequest,
  InvoiceSaveResult,
} from "./invoice-types";

export async function saveInvoice(
  request: InvoiceSaveRequest,
): Promise<InvoiceSaveResult> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email || !isAdminEmail(email)) {
    throw new Error("No autorizado.");
  }

  try {
    await persistInvoice(request, email);
    return { ok: true };
  } catch (error) {
    if (error instanceof InvoiceNumberConflictError) {
      return {
        ok: false,
        message:
          "Ese número de factura ya existe en esta serie. Cambia el número para guardar otra factura.",
      };
    }
    if (error instanceof InvoiceContentConflictError) {
      return {
        ok: false,
        message:
          "Esta factura ya se guardó con otros datos. Cambia el número para guardarla como una factura nueva.",
      };
    }
    if (error instanceof MongoConfigurationError) {
      return {
        ok: false,
        message:
          "Configura MONGODB_URI en .env.local para poder guardar facturas.",
      };
    }

    const errorName =
      error instanceof Error ? error.name : "Unknown persistence error";
    const errorCode =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "number"
        ? error.code
        : undefined;
    const errorMessage =
      error instanceof Error ? error.message : "Unknown persistence error";
    console.error("Invoice persistence failed:", errorName, errorCode, errorMessage);

    if (
      errorName === "MongoServerSelectionError" ||
      errorName === "MongoNetworkError" ||
      errorName === "MongoNetworkTimeoutError"
    ) {
      return {
        ok: false,
        message:
          "No se pudo conectar con MongoDB. Verifica la red/DNS y que tu IP esté habilitada en MongoDB Atlas.",
      };
    }
    if (errorName === "MongoServerError" && errorCode === 18) {
      return {
        ok: false,
        message:
          "MongoDB rechazó las credenciales de MONGODB_URI. Revisa el usuario y la contraseña.",
      };
    }

    return {
      ok: false,
      message:
        "No se pudo guardar la factura. Verifica la conexión con MongoDB e inténtalo de nuevo.",
    };
  }
}

export async function getInvoiceHistory(
  type: InvoiceHistoryType,
): Promise<InvoiceHistoryResult> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email || !isAdminEmail(email)) {
    return { ok: false, message: "No autorizado." };
  }

  if (type !== "client" && type !== "actor") {
    return { ok: false, message: "Tipo de factura no válido." };
  }

  try {
    return { ok: true, invoices: await loadInvoiceHistory(type) };
  } catch (error) {
    const errorName =
      error instanceof Error ? error.name : "Unknown history error";
    const errorCode =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "number"
        ? error.code
        : undefined;
    const errorMessage =
      error instanceof Error ? error.message : "Unknown invoice history error";
    console.error(
      "Invoice history read failed:",
      errorName,
      errorCode,
      errorMessage,
    );

    return {
      ok: false,
      message:
        error instanceof MongoConfigurationError
          ? "Configura MONGODB_URI en .env.local para poder consultar facturas."
          : "No se pudo cargar el historial. Verifica la conexión con MongoDB e inténtalo de nuevo.",
    };
  }
}
