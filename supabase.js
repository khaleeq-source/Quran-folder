import { createClient } from "@supabase/supabase-js";
import { auth } from "./firebase.js";

const supabaseUrl = "YOUR_EXISTING_SUPABASE_PROJECT_URL";
const supabaseKey = "YOUR_EXISTING_SUPABASE_PUBLISHABLE_KEY";

export const supabase = createClient(
  supabaseUrl,
  supabaseKey,
  {
    accessToken: async () => {
      const user = auth.currentUser;
      return user ? await user.getIdToken() : null;
    }
  }
);