import { GoogleGenAI, Type } from "@google/genai";

// Free-tier Gemini models ordered from primary to lightweight fallbacks
const FREE_TIER_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
];

/**
 * Validates incoming POST payload from the TripWise AI frontend.
 * Returns { valid: true, sanitized } or { valid: false, error }.
 */
function validateTripPayload(body) {
  if (!body || typeof body !== "object") {
    return { valid: false, error: "Invalid JSON request body." };
  }

  const destination =
    typeof body.destination === "string" ? body.destination.trim() : "";
  const days = Number(body.days);
  const budgetINR = Number(body.budgetINR);
  const travelType =
    typeof body.travelType === "string" ? body.travelType.trim() : "";
  const interests = Array.isArray(body.interests)
    ? body.interests
        .filter((item) => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
    : [];
  const preferences =
    typeof body.preferences === "string"
      ? body.preferences.trim().slice(0, 600)
      : "";

  const allowedTravelTypes = ["Solo", "Friends", "Family", "Couple"];

  if (!destination || destination.length < 2 || destination.length > 100) {
    return {
      valid: false,
      error: "Destination must be between 2 and 100 characters.",
    };
  }

  if (!Number.isInteger(days) || days < 1 || days > 30) {
    return {
      valid: false,
      error: "Number of travel days must be a whole number between 1 and 30.",
    };
  }

  if (!Number.isFinite(budgetINR) || budgetINR < 1000 || budgetINR > 10000000) {
    return {
      valid: false,
      error: "Budget in INR must be between ₹1,000 and ₹1,00,00,000.",
    };
  }

  if (!allowedTravelTypes.includes(travelType)) {
    return {
      valid: false,
      error: "Travel type must be one of: Solo, Friends, Family, or Couple.",
    };
  }

  if (interests.length === 0) {
    return {
      valid: false,
      error: "Please select at least one travel interest.",
    };
  }

  return {
    valid: true,
    sanitized: {
      destination,
      days,
      budgetINR,
      travelType,
      interests,
      preferences,
    },
  };
}

/**
 * Strips optional markdown ```json ... ``` wrappers before JSON.parse.
 */
function parseModelJson(rawText) {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

/**
 * Structured output schema enforcing the exact JSON shape expected by TripWise AI.
 */
const itineraryResponseSchema = {
  type: Type.OBJECT,
  properties: {
    destinationIntroduction: {
      type: Type.STRING,
      description:
        "A concise, engaging overview of the destination tailored to the traveler type and selected interests.",
    },
    costDisclaimer: {
      type: Type.STRING,
      description:
        "Explicit notice stating that all rupee amounts and activity costs are approximate estimates, not live or guaranteed prices.",
    },
    itinerary: {
      type: Type.ARRAY,
      description: "Day-by-day schedule covering each requested travel day.",
      items: {
        type: Type.OBJECT,
        properties: {
          day: {
            type: Type.INTEGER,
            description: "Day number starting at 1.",
          },
          theme: {
            type: Type.STRING,
            description: "Short focus title for the day.",
          },
          morning: {
            type: Type.OBJECT,
            properties: {
              activity: { type: Type.STRING },
              placesToVisit: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              estimatedActivityCostINR: {
                type: Type.STRING,
                description:
                  "Estimated cost in INR labelled as an estimate (e.g., 'Est. ₹500–₹800' or 'Est. Free').",
              },
            },
            required: ["activity", "placesToVisit", "estimatedActivityCostINR"],
          },
          afternoon: {
            type: Type.OBJECT,
            properties: {
              activity: { type: Type.STRING },
              placesToVisit: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              estimatedActivityCostINR: {
                type: Type.STRING,
                description:
                  "Estimated cost in INR labelled as an estimate (e.g., 'Est. ₹1,000–₹1,500').",
              },
            },
            required: ["activity", "placesToVisit", "estimatedActivityCostINR"],
          },
          evening: {
            type: Type.OBJECT,
            properties: {
              activity: { type: Type.STRING },
              placesToVisit: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              estimatedActivityCostINR: {
                type: Type.STRING,
                description:
                  "Estimated cost in INR labelled as an estimate (e.g., 'Est. ₹600–₹900').",
              },
            },
            required: ["activity", "placesToVisit", "estimatedActivityCostINR"],
          },
        },
        required: ["day", "theme", "morning", "afternoon", "evening"],
      },
    },
    budgetBreakdownINR: {
      type: Type.OBJECT,
      description:
        "Estimated INR allocation across accommodation, food, transport, and activities within the user's total budget.",
      properties: {
        totalBudgetINR: { type: Type.NUMBER },
        accommodationEstimateINR: {
          type: Type.STRING,
          description:
            "Estimated accommodation cost in INR (clearly labelled as an estimate).",
        },
        foodEstimateINR: {
          type: Type.STRING,
          description:
            "Estimated food cost in INR (clearly labelled as an estimate).",
        },
        transportEstimateINR: {
          type: Type.STRING,
          description:
            "Estimated local/trip transport cost in INR (clearly labelled as an estimate).",
        },
        activitiesEstimateINR: {
          type: Type.STRING,
          description:
            "Estimated activities/entry cost in INR (clearly labelled as an estimate).",
        },
        budgetNotes: {
          type: Type.STRING,
          description: "Brief note on how the estimate fits the requested INR budget.",
        },
      },
      required: [
        "totalBudgetINR",
        "accommodationEstimateINR",
        "foodEstimateINR",
        "transportEstimateINR",
        "activitiesEstimateINR",
        "budgetNotes",
      ],
    },
    travelTips: {
      type: Type.ARRAY,
      description: "Practical, destination-specific tips for a smooth trip.",
      items: {
        type: Type.STRING,
      },
    },
  },
  required: [
    "destinationIntroduction",
    "costDisclaimer",
    "itinerary",
    "budgetBreakdownINR",
    "travelTips",
  ],
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error("Missing GEMINI_API_KEY environment variable.");
    return res.status(500).json({
      error:
        "GEMINI_API_KEY is missing in .env (or Vercel Environment Variables). Add it and restart your server.",
    });
  }

  let parsedBody = req.body;
  if (typeof parsedBody === "string") {
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      return res.status(400).json({ error: "Malformed JSON payload." });
    }
  }

  const validation = validateTripPayload(parsedBody);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }

  const { destination, days, budgetINR, travelType, interests, preferences } =
    validation.sanitized;

  const prompt = `Create a detailed ${days}-day travel itinerary for ${destination}.
Traveler Type: ${travelType}
Total Budget: ₹${budgetINR.toLocaleString("en-IN")} INR
Interests: ${interests.join(", ")}
Additional Preferences: ${preferences || "None provided"}

Rules:
- Group nearby places logically for each day's morning, afternoon, and evening slots.
- Include specific places to visit in every time slot.
- Label every cost figure as an approximate estimate (e.g., "Est. ₹..."), never as live or guaranteed pricing.
- Keep the budget breakdown realistic for ₹${budgetINR.toLocaleString("en-IN")} across accommodation, food, transport, and activities.`;

  const ai = new GoogleGenAI({ apiKey });
  let lastError = null;

  for (const model of FREE_TIER_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            "You are TripWise AI, an expert travel planner. Always return strictly valid JSON matching the requested schema. All prices and budgets are approximate estimates, not live rates.",
          responseMimeType: "application/json",
          responseSchema: itineraryResponseSchema,
          temperature: 0.7,
        },
      });

      const rawText = response?.text;
      if (!rawText) {
        lastError = new Error(`Model ${model} returned an empty response.`);
        continue;
      }

      const structuredPlan = parseModelJson(rawText);

      return res.status(200).json({
        success: true,
        modelUsed: model,
        data: structuredPlan,
      });
    } catch (error) {
      lastError = error;
      console.error(`Gemini error on model ${model}:`, error);
    }
  }

  const detail =
    lastError instanceof Error && lastError.message
      ? lastError.message
      : "Unable to generate itinerary right now. Please try again later.";

  const statusCode =
    typeof lastError?.status === "number" &&
    lastError.status >= 400 &&
    lastError.status < 600
      ? lastError.status
      : 500;

  return res.status(statusCode).json({
    error: detail,
  });
}