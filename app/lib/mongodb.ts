import "server-only";

import { MongoClient } from "mongodb";

type MongoGlobal = typeof globalThis & {
  __invoiceMongoClientPromise?: Promise<MongoClient>;
};

const globalForMongo = globalThis as MongoGlobal;

export class MongoConfigurationError extends Error {
  constructor() {
    super("MONGODB_URI is not configured.");
    this.name = "MongoConfigurationError";
  }
}

export async function getMongoDatabase() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new MongoConfigurationError();
  }

  let clientPromise = globalForMongo.__invoiceMongoClientPromise;
  if (!clientPromise) {
    clientPromise = new MongoClient(uri).connect();
    globalForMongo.__invoiceMongoClientPromise = clientPromise;
    void clientPromise.catch(() => {
      if (globalForMongo.__invoiceMongoClientPromise === clientPromise) {
        delete globalForMongo.__invoiceMongoClientPromise;
      }
    });
  }

  const client = await clientPromise;
  return client.db("Billing_DB");
}
