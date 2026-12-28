import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

if (!getApps().length) {
  const serviceAccountText = process.env.FIREBASE_SERVICE_ACCOUNT;

  if (!serviceAccountText) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is missing.");
  }

  const serviceAccount = JSON.parse(serviceAccountText);

  initializeApp({
    credential: cert(serviceAccount),
  });
}

export const handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  try {
    const authorization = event.headers.authorization || "";
    const token = authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";

    if (!token) {
      return {
        statusCode: 401,
        body: JSON.stringify({ error: "Missing Firebase token" }),
      };
    }

    const auth = getAuth();
    const db = getFirestore();

    const decoded = await auth.verifyIdToken(token);
    const uid = decoded.uid;

    const userRecord = await auth.getUser(uid);

    const adminRecord = await db
      .collection("admins")
      .doc(uid)
      .get();

    const isAdmin =
      adminRecord.exists &&
      adminRecord.data().enabled === true;

    await auth.setCustomUserClaims(uid, {
      ...(userRecord.customClaims || {}),
      role: "authenticated",
      is_admin: isAdmin,
    });

    return {
      statusCode: 200,
      body: JSON.stringify({
        success: true,
        isAdmin,
      }),
    };
  } catch (error) {
    console.error("Role assignment error:", error);

    return {
      statusCode: 401,
      body: JSON.stringify({
        error: "Authentication failed",
      }),
    };
  }
};
