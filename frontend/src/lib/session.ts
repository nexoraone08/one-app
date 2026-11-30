// Session boundary: Clerk owns identity; the frontend's duty is wiping the react-query
// cache and the active-company pointer so one account's data never renders for the next.
import { queryClient } from "./queryClient";
import { setActiveCompany } from "./api";

export function beginSession(): void {
  queryClient.clear();
}

// Every sign-out control goes through here with Clerk's signOut.
export async function endSession(signOut: () => Promise<unknown>): Promise<void> {
  try {
    await signOut();
  } finally {
    setActiveCompany(null);
    queryClient.clear();
    window.location.assign("/");
  }
}
