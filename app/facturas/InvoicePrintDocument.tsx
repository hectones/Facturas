"use client";

import Image from "next/image";

type PrintableInvoiceLine = {
  description: string;
  quantity: string;
  unitPrice: string;
  total: string;
};

type PrintableInvoiceBase = {
  invoiceNumber: string;
  date: string;
  issuer: {
    representative: string;
    email: string;
    location: string;
  };
  total: string;
};

export type PrintableInvoice =
  | (PrintableInvoiceBase & {
      type: "client";
      recipient: {
        companyName: string;
        registrationNumber: string;
        fiscalAddress: string;
        country: string;
        state: string;
      };
      items: PrintableInvoiceLine[];
    })
  | (PrintableInvoiceBase & {
      type: "actor";
      recipient: {
        name: string;
        paymentMethod: string;
        id: string;
      };
      series: Array<{
        name: string;
        concepts: Array<
          PrintableInvoiceLine & {
            character: string;
          }
        >;
      }>;
    });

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

export function getInvoicePrintTitle(invoice: PrintableInvoice): string {
  const recipientName =
    invoice.type === "client"
      ? invoice.recipient.companyName
      : invoice.recipient.name;
  const safeRecipient =
    sanitizeFileNamePart(recipientName) ||
    (invoice.type === "client" ? "cliente" : "actor");
  const safeNumber = sanitizeFileNamePart(invoice.invoiceNumber) || "sin_numero";

  return `factura_${safeRecipient}_${safeNumber}`;
}

export function getInvoiceTotalSizeClass(total: string): string {
  const textLength = `USD ${total}`.length;
  if (textLength > 28) {
    return "--extra-long";
  }
  if (textLength > 20) {
    return "--long";
  }
  if (textLength > 14) {
    return "--medium";
  }
  if (textLength > 10) {
    return "--compact";
  }
  return "";
}

export default function InvoicePrintDocument({
  invoice,
  invoicePaymentDetails,
}: {
  invoice: PrintableInvoice;
  invoicePaymentDetails: string[];
}) {
  const totalSizeClass = getInvoiceTotalSizeClass(invoice.total);

  if (invoice.type === "client") {
    return (
      <article
        aria-hidden="true"
        className="invoice-print invoice-print--client"
      >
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
            <strong>{invoice.invoiceNumber}</strong>
          </div>
        </header>

        <div className="invoice-print-parties invoice-print-client-parties">
          <section className="invoice-print-client-card">
            <h2>
              Bill To: <span>{invoice.recipient.companyName}</span>
            </h2>
            <p>
              <strong>Registration Number:</strong>{" "}
              {invoice.recipient.registrationNumber}
            </p>
            <p>
              <strong>Address:</strong> {invoice.recipient.fiscalAddress}
            </p>
            <p>
              <strong>Location:</strong> {invoice.recipient.state},{" "}
              {invoice.recipient.country}
            </p>
          </section>
          <section className="invoice-print-client-card invoice-print-client-issuer">
            <p>
              <strong>Representative:</strong> {invoice.issuer.representative}
            </p>
            <p>
              <strong>Email:</strong> {invoice.issuer.email}
            </p>
            <p>
              <strong>Location:</strong> {invoice.issuer.location}
            </p>
            <p>
              <strong>Date:</strong> {getDateLabel(invoice.date)}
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
              {invoice.items.map((item, index) => (
                <tr key={`${invoice.invoiceNumber}-${index}`}>
                  <td>{item.description}</td>
                  <td>{item.quantity}</td>
                  <td>{item.unitPrice}</td>
                  <td>{item.total}</td>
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
          <strong className={`invoice-print-client-total${totalSizeClass}`}>
            USD {invoice.total}
          </strong>
        </div>
      </article>
    );
  }

  return (
    <article aria-hidden="true" className="invoice-print invoice-print--actor">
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
          <strong>{invoice.invoiceNumber}</strong>
        </div>
      </header>

      <div className="invoice-print-parties invoice-print-actor-parties">
        <section className="invoice-print-actor-card">
          <h2>
            Bill To: <span>{invoice.recipient.name}</span>
          </h2>
          <p>
            <strong>Payment Method:</strong> {invoice.recipient.paymentMethod}
          </p>
          <p>
            <strong>ID:</strong> {invoice.recipient.id}
          </p>
        </section>
        <section className="invoice-print-actor-card invoice-print-actor-issuer">
          <p>
            <strong>Representative:</strong> {invoice.issuer.representative}
          </p>
          <p>
            <strong>Email:</strong> {invoice.issuer.email}
          </p>
          <p>
            <strong>Location:</strong> {invoice.issuer.location}
          </p>
          <p>
            <strong>Date:</strong> {getDateLabel(invoice.date)}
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
            {invoice.series.flatMap((series, seriesIndex) =>
              series.concepts.map((item, conceptIndex) => (
                <tr key={`${seriesIndex}-${conceptIndex}`}>
                  <td>{series.name}</td>
                  <td>{item.character}</td>
                  <td>{item.description}</td>
                  <td>{item.quantity}</td>
                  <td>{item.unitPrice}</td>
                  <td>{item.total}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <div className="invoice-print-actor-footer">
        <strong className={`invoice-print-actor-total${totalSizeClass}`}>
          USD {invoice.total}
        </strong>
      </div>
    </article>
  );
}
