-- Migration 016: "একটু পড়ে নিন" — বইয়ের নমুনা অংশ (১–২ ইউনিটের পিডিএফ), কেনার আগে সবাই অ্যাপের ভেতরে পড়তে পারবে
-- নমুনা ফাইলটি public-media স্টোরেজে থাকে (আগেই তৈরি), তাই নতুন বাকেট বা নীতি লাগে না। Safe to run more than once.
alter table public.products add column if not exists sample_url text;
