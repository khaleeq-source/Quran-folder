import { createClient } from "@supabase/supabase-js";
import { auth } from "./firebase.js";

const supabaseUrl = "https://pxeoysjwfezfxrqtnwuu.supabase.co/rest/v1/";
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