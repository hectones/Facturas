export type InvoiceSaveLine = {
  character?: string;
  description: string;
  quantity: string;
  unitPrice: string;
};

type InvoiceSaveBase = {
  requestId: string;
  invoiceNumber: string;
  date: string;
  issuer: {
    representative: string;
    location: string;
  };
};

export type InvoiceSaveRequest =
  | (InvoiceSaveBase & {
      type: "client";
      recipient: {
        companyName: string;
        registrationNumber: string;
        fiscalAddress: string;
        country: string;
        state: string;
      };
      items: InvoiceSaveLine[];
    })
  | (InvoiceSaveBase & {
      type: "actor";
      recipient: {
        name: string;
        paymentMethod: string;
        id: string;
      };
      series: Array<{
        name: string;
        concepts: InvoiceSaveLine[];
      }>;
    });

export type InvoiceSaveResult =
  | { ok: true }
  | { ok: false; message: string };
