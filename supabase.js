import { createClient } from "@supabase/supabase-js";
import { auth } from "./firebase.js";

const supabaseUrl = "https://pxeoysjwfezfxrqtnwuu.supabase.co";
const supabaseKey = "sb_publishable_GR2-Rya6Qx5JdxnsLJ9Lqg_9CMMV4--";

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