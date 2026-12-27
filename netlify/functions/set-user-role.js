
import admin from "firebase-admin";

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(
    process.env.FIREBASE_SERVICE_ACCOUNT
  );

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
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

    const decoded = await admin.auth().verifyIdToken(token);
    const uid = decoded.uid;

    const userRecord = await admin.auth().getUser(uid);

    const adminRecord = await admin
      .firestore()
      .collection("admins")
      .doc(uid)
      .get();

    const isAdmin =
      adminRecord.exists &&
      adminRecord.data().enabled === true;

    await admin.auth().setCustomUserClaims(uid, {
      ...userRecord.customClaims,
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
