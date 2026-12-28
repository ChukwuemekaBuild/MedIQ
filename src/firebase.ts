import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { initializeFirestore, doc, getDocFromServer } from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";

const readEnv = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const resolvedConfig = {
  projectId: readEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID) || firebaseConfig.projectId,
  appId: readEnv(import.meta.env.VITE_FIREBASE_APP_ID) || firebaseConfig.appId,
  apiKey: readEnv(import.meta.env.VITE_FIREBASE_API_KEY) || firebaseConfig.apiKey,
  authDomain: readEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN) || firebaseConfig.authDomain,
  firestoreDatabaseId:
    readEnv(import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) ||
    firebaseConfig.firestoreDatabaseId ||
    "(default)",
  storageBucket: readEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET) || firebaseConfig.storageBucket,
  messagingSenderId:
    readEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID) || firebaseConfig.messagingSenderId,
};

const app = initializeApp(resolvedConfig);

export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
    ignoreUndefinedProperties: true,
  },
  resolvedConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export const BOOTSTRAPPED_ADMIN_EMAIL = "chukwuemekavictor726@gmail.com";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  const probe = async (): Promise<"ok" | "offline"> => {
    try {
      await getDocFromServer(doc(db, "test", "connection"));
      return "ok";
    } catch (error) {
      if (error instanceof Error && error.message.includes("the client is offline")) {
        return "offline";
      }
      // Permission denied or missing test doc means connection reached Firestore server
      return "ok";
    }
  };

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }

  if ((await probe()) === "ok") return true;
  await new Promise((r) => setTimeout(r, 1500));
  if ((await probe()) === "ok") return true;
  await new Promise((r) => setTimeout(r, 3000));
  if ((await probe()) === "ok") return true;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }
  console.error("Please check your Firebase configuration.");
  return false;
}
