"""Dev helper: create/reuse Clerk test users and print session tokens (never prints secrets)."""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
SK = os.environ["CLERK_SECRET_KEY"]


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path,
                                 data=json.dumps(body).encode() if body is not None else None, method=method,
                                 headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json",
                                          "User-Agent": "emergent-test"})
    return json.load(urllib.request.urlopen(req))


def get_user(email):
    found = bapi("/users?email_address=" + urllib.parse.quote(email), method="GET")
    if found:
        return found[0]
    return bapi("/users", {"email_address": [email], "first_name": email.split("+")[0].capitalize()})


if __name__ == "__main__":
    mode = sys.argv[1]
    email = sys.argv[2]
    user = get_user(email)
    if mode == "token":
        session = bapi("/sessions", {"user_id": user["id"]})
        print(bapi(f"/sessions/{session['id']}/tokens", {"expires_in_seconds": 3600})["jwt"])
    elif mode == "ticket":
        print(bapi("/sign_in_tokens", {"user_id": user["id"], "expires_in_seconds": 3600})["token"])
