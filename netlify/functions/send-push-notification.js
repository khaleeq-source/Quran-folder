
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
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

    let recipientTokens = [];
    let title = "";
    let body = "";

    // NEW ACCOUNT REGISTRATION
    if (type === "new_registration") {
      if (!uid || decoded.uid !== uid) {
        return {
          statusCode: 403,
          body: JSON.stringify({ error: "Not authorized" }),
        };
      }

      const userRef = db.collection("users").doc(uid);
      let newUser;

      const alreadyNotified = await db.runTransaction(async (transaction) => {
        const userDoc = await transaction.get(userRef);

        if (!userDoc.exists) return true;

        const userData = userDoc.data();
        const createdAt = userData.createdAt?.toDate?.();

        if (
          !createdAt ||
          Date.now() - createdAt.getTime() > 10 * 60 * 1000 ||
          userData.registrationPushSent === true
        ) {
          return true;
        }

        newUser = userData;

        transaction.update(userRef, {
          registrationPushSent: true,
          registrationPushSentAt: FieldValue.serverTimestamp()
        });

        // Show the new registration in the admin's Notifications list.
        transaction.set(db.collection("notifications").doc(`${uid}_registered`), {
          type: "new_registration",
          newUserId: uid,
          studentName: userData.name || "New user",
          message: `New account registered (${userData.email || "no email"}).`,
          createdAt: FieldValue.serverTimestamp()
        });

        return false;
      });

      if (alreadyNotified) {
        return {
          statusCode: 200,
          body: JSON.stringify({ success: true, sent: 0 }),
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

      title = "New account registration";
      body = `${newUser.name || "A new user"} (${newUser.email || "No email"}) has registered on Surah Al-Mulk Test.`;
    }

    // STUDENT SUBMITTED A TEST
    else if (type === "test_submitted") {
      if (!testId) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: "Missing test ID" }),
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

    // ADMIN GRADED A TEST
    else if (type === "result_ready") {
      if (!testId || !uid) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: "Missing test ID or student ID" }),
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

    else {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid notification type" }),
      };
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
