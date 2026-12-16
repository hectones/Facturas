export type InvoiceHistoryType = "client" | "actor";

export type InvoiceHistoryLine = {
  character?: string;
  description: string;
  quantity: string;
  unitPrice: string;
  amount: string;
};

type InvoiceHistoryBase = {
  invoiceNumber: string;
  date: string;
  issuer: {
    representative: string;
    email: string;
    location: string;
  };
  total: string;
  createdAt: string;
};

export type InvoiceHistoryInvoice =
  | (InvoiceHistoryBase & {
      type: "client";
      recipient: {
        companyName: string;
        registrationNumber: string;
        fiscalAddress: string;
        country: string;
        state: string;
      };
      items: InvoiceHistoryLine[];
    })
  | (InvoiceHistoryBase & {
      type: "actor";
      recipient: {
        name: string;
        paymentMethod: string;
        id: string;
      };
      series: Array<{
        name: string;
        concepts: InvoiceHistoryLine[];
      }>;
    });

export type InvoiceHistoryResult =
  | { ok: true; invoices: InvoiceHistoryInvoice[] }
  | { ok: false; message: string };
