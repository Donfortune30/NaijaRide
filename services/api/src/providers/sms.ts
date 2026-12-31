export async function sendOtpSms(to: string, otp: string): Promise<void> {
  const apiKey = process.env.TERMII_API_KEY;
  const senderId = process.env.TERMII_SENDER_ID;
  if (!apiKey || !senderId) throw new Error("SMS provider is not configured");
  const response = await fetch("https://api.ng.termii.com/api/sms/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      to, from: senderId, sms: `Your NaijaRide verification code is ${otp}. It expires in 5 minutes. Do not share this code.`,
      type: "plain", channel: "generic", api_key: apiKey
    }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`SMS provider returned HTTP ${response.status}`);
}
