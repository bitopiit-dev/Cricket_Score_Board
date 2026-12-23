import { useRef, useState } from 'react';
import { btn, Card } from '../../components/common/controls';
import {
  countsText,
  downloadBackup,
  readBackupFile,
  restoreBackup,
  type TournamentBackup,
} from '../../sync/backup';
import { StatusLine, useStatus } from './shared';

/**
 * ব্যাকআপ: one click saves the whole tournament (fixtures, teams, players,
 * committee, every match score) as one file; one click imports such a file
 * back — this tournament again, or another tournament on a fresh copy of
 * the site. Import replaces the lists and matches in the file; it never
 * deletes matches that are not in the file.
 */
export function BackupAdmin({ email }: { email: string }) {
  const status = useStatus();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<TournamentBackup | null>(null);

  const pick = async (file: File | undefined) => {
    setPending(null);
    if (!file) return;
    await status.run(async () => {
      const backup = await readBackupFile(file);
      setPending(backup);
      return `ফাইল ঠিক আছে: ${countsText(backup.counts)}। নিচে দেখে ইমপোর্ট করুন।`;
    });
  };

  const restore = () => {
    if (!pending) return;
    const when = pending.exportedAt ? ` (${pending.exportedAt.slice(0, 10)}-এর ব্যাকআপ)` : '';
    if (
      !confirm(
        `ইমপোর্ট করলে সবার ফোনে এই টুর্নামেন্ট চালু হবে${when}:\n${countsText(pending.counts)}\n\nবর্তমান ফিক্সচার, দল ও কমিটি বদলে যাবে। ফাইলে নেই এমন ম্যাচ মুছবে না। নিশ্চিত?`,
      )
    )
      return;
    void status.run(async () => {
      await restoreBackup(pending, email);
      setPending(null);
      if (fileRef.current) fileRef.current.value = '';
      return `ইমপোর্ট হয়েছে: ${countsText(pending.counts)}। সবার ফোনে এখন এই টুর্নামেন্ট দেখাবে।`;
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">1. Export — পুরো টুর্নামেন্ট ব্যাকআপ</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          এক ক্লিকে ফিক্সচার, সব দল ও খেলোয়াড়, কমিটি আর সব ম্যাচের পুরো স্কোর একটা ফাইলে ডাউনলোড হবে।
          টুর্নামেন্ট শেষে ফাইলটা নিরাপদ জায়গায় রেখে দিন — পরে এই ফাইল দিয়েই পুরো টুর্নামেন্ট আবার ফিরিয়ে
          আনা যাবে।
        </p>
        <button
          type="button"
          className={btn.primary}
          disabled={status.busy}
          onClick={() =>
            void status.run(async () => {
              const counts = await downloadBackup(email);
              return `ব্যাকআপ ডাউনলোড হয়েছে: ${countsText(counts)}।`;
            })
          }
        >
          ⬇️ Export করুন — ব্যাকআপ ডাউনলোড (এক ক্লিক)
        </button>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">2. Import — টুর্নামেন্ট ইমপোর্ট</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          আগে ডাউনলোড করা ব্যাকআপ ফাইল বেছে নিন। ফাইল ঠিক থাকলে কী কী আছে দেখাবে, তারপর এক ক্লিকে
          ইমপোর্ট হবে — এই টুর্নামেন্ট হোক বা অন্য কোনো টুর্নামেন্ট। ইমপোর্টে বর্তমান ফিক্সচার, দল ও কমিটি বদলে
          যাবে; ফাইলে নেই এমন ম্যাচ মুছবে না।
        </p>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="ব্যাকআপ ফাইল বেছে নিন"
          className="text-sm"
          disabled={status.busy}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        {pending && (
          <div className="rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800">
            <p className="font-semibold">{countsText(pending.counts)}</p>
            {pending.exportedAt && (
              <p className="text-slate-500 dark:text-slate-400">
                ব্যাকআপের তারিখ: {pending.exportedAt.slice(0, 10)}
                {pending.exportedBy ? ` · ${pending.exportedBy}` : ''}
              </p>
            )}
          </div>
        )}
        <button
          type="button"
          className={btn.primary}
          disabled={status.busy || !pending}
          onClick={restore}
        >
          ⬆️ Import করুন — ইমপোর্ট (এক ক্লিক)
        </button>
        <StatusLine msg={status.msg} />
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">নতুন টুর্নামেন্টের জন্য</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>আগে উপরের বাটনে পুরনো টুর্নামেন্টের ব্যাকআপ ডাউনলোড করে নিরাপদে রাখুন।</li>
          <li>নতুন টুর্নামেন্টের ব্যাকআপ ফাইল থাকলে সেটা ইমপোর্ট করুন — সব একসাথে বসে যাবে।</li>
          <li>
            ফাইল না থাকলে ফিক্সচার আর দল ও খেলোয়াড় ট্যাবে নতুন তালিকা বসান। পুরনো ম্যাচ স্কোর ট্যাব থেকে
            আলাদা করে মুছতে হবে — ইমপোর্ট নিজে কিছু মোছে না।
          </li>
          <li>দরকার হলে পুরনো ব্যাকআপ ফাইল আবার ইমপোর্ট করলেই আগের টুর্নামেন্ট ফিরে আসবে।</li>
        </ol>
      </Card>
    </div>
  );
}
