
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

if (!getApps().length) {
  const serviceAccount = JSON.parse(
    process.env.FIREBASE_SERVICE_ACCOUNT
  );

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
        body: JSON.stringify({ error: "Missing authentication token" }),
      };
    }

    const decoded = await getAuth().verifyIdToken(token);
    const db = getFirestore();

    const { type, testId, uid } = JSON.parse(event.body || "{}");

    if (!testId || !["test_submitted", "result_ready"].includes(type)) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid notification request" }),
      };
    }

    const testDoc = await db.collection("tests").doc(testId).get();

    if (!testDoc.exists) {
      return {
        statusCode: 404,
        body: JSON.stringify({ error: "Test not found" }),
      };
    }

    const test = testDoc.data();
    let recipientTokens = [];
    let title = "";
    let body = "";

    if (type === "test_submitted") {
      if (
        test.uid !== decoded.uid ||
        test.status !== "Submitted · awaiting admin review"
      ) {
        return {
          statusCode: 403,
          body: JSON.stringify({ error: "Not authorized" }),
        };
      }

      const admins = await db.collection("admins").get();

      for (const admin of admins.docs) {
        if (admin.data().enabled !== true) continue;

        const tokenDoc = await db
          .collection("pushTokens")
          .doc(admin.id)
          .get();

        if (tokenDoc.exists && tokenDoc.data().token) {
          recipientTokens.push(tokenDoc.data().token);
        }
      }

      title = "New recitation submission";
      body = `${test.studentName || "A student"} has submitted a test for grading.`;
    }

    if (type === "result_ready") {
      const adminDoc = await db
        .collection("admins")
        .doc(decoded.uid)
        .get();

      if (
        !adminDoc.exists ||
        adminDoc.data().enabled !== true ||
        test.uid !== uid ||
        test.status !== "Graded · visible to student"
      ) {
        return {
          statusCode: 403,
          body: JSON.stringify({ error: "Not authorized" }),
        };
      }

      const tokenDoc = await db
        .collection("pushTokens")
        .doc(uid)
        .get();

      if (tokenDoc.exists && tokenDoc.data().token) {
        recipientTokens.push(tokenDoc.data().token);
      }

      title = "Your recitation result is ready";
      body = `Your test has been graded. Your score is ${test.score}/100.`;
    }

    if (recipientTokens.length > 0) {
      await getMessaging().sendEachForMulticast({
        tokens: [...new Set(recipientTokens)],
        notification: { title, body },
        webpush: {
          fcmOptions: {
            link: "/",
          },
        },
      });
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        success: true,
        sent: recipientTokens.length,
      }),
    };
  } catch (error) {
    console.error("Push notification error:", error);

    return {
      statusCode: 500,
      body: JSON.stringify({
        error: "Could not send notification",
      }),
    };
  }
};
