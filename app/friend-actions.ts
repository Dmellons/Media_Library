"use server";
// app/friend-actions.ts — friends, who sees a person's ratings, and invitations.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { acceptRequest, askToBeFriends, cancelInvite, createInvite, endFriendship, redeemInvite, setSharing } from "@/lib/friends";

const text = (form: FormData, name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
};

/** The header counts requests and title pages show friends' ratings, so everything is read again. */
const refreshAll = () => revalidatePath("/", "layout");

export async function addFriend(form: FormData) {
    const user = await requireUser();
    const email = text(form, "email").slice(0, 320);
    if (!email) return;
    const outcome = await askToBeFriends(user, email);
    refreshAll();
    redirect(`/friends?ask=${outcome}#add`);
}

export async function acceptFriend(form: FormData) {
    const user = await requireUser();
    await acceptRequest(user, text(form, "userId"));
    refreshAll();
}

/** Declines a request, takes one back, or ends a friendship. The other person is not told. */
export async function removeFriend(form: FormData) {
    const user = await requireUser();
    await endFriendship(user, text(form, "userId"));
    refreshAll();
    if (text(form, "then") === "friends") redirect("/friends");
}

export async function shareRatings(form: FormData) {
    const user = await requireUser();
    await setSharing(user, text(form, "shared") === "true" ? "friends" : "private");
    refreshAll();
}

// Only an admin decides who may join.

export async function inviteSomeone(form: FormData) {
    const user = await requireUser();
    if (user.role !== "admin") return;
    await createInvite(user, text(form, "label").slice(0, 60) || null);
    refreshAll();
}

export async function withdrawInvite(form: FormData) {
    const user = await requireUser();
    await cancelInvite(user, text(form, "inviteId"));
    refreshAll();
}

/** For someone who already has an account and opened an invitation. */
export async function acceptInvite(form: FormData) {
    const user = await requireUser();
    const token = text(form, "token");
    if (!(await db.transaction((tx) => redeemInvite(tx, token, user.id)))) redirect(`/invite/${encodeURIComponent(token)}`);
    refreshAll();
    redirect("/friends");
}
