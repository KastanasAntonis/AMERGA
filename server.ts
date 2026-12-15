import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf("--port");
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  if (process.env.NODE_ENV !== "production") {
    return Number(process.env.DEFAULT_APP_PORT) || 3000;
  }
  return Number(process.env.PORT) || 3000;
}

const PORT = resolvePort();

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Λείπει το GEMINI_API_KEY από το περιβάλλον του διακομιστή.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("API_KEY_INVALID") || raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 403,
      message: "Το κλειδί API δεν είναι έγκυρο ή δεν έχει δικαιώματα. Ελέγξτε τις ρυθμίσεις στο Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message: "Υπέρβαση ορίου κλήσεων API. Δοκιμάστε ξανά σε λίγα δευτερόλεπτα.",
    };
  }
  return {
    status: 500,
    message: raw || "Παρουσιάστηκε σφάλμα κατά την επικοινωνία με το σύστημα ΑΙ.",
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Official Greek Public Works Document Generator (Ν. 4412/2016)
  app.post("/api/ai/generate-document", async (req, res) => {
    try {
      const { documentType, project, organization, customNotes, financialSummary } = req.body ?? {};
      if (!documentType || !project) {
        return res.status(400).json({ error: "Απαιτούνται ο τύπος εγγράφου και τα στοιχεία του έργου." });
      }

      const ai = getAiClient();
      const systemInstruction = `Είσαι ανώτερος Νομικός Σύμβουλος και Επιβλέπων Πολιτικός Μηχανικός Δημοσίων Έργων στην Ελλάδα, με άριστη γνώση του Ν. 4412/2016 (όπως τροποποιήθηκε με τον Ν. 4782/2021), του ΕΣΗΔΗΣ και της διοικητικής πρακτικής των Τεχνικών Υπηρεσιών.
Συντάσσεις επίσημα, έτοιμα προς υπογραφή και πρωτοκόλληση έγγραφα στην ελληνική γλώσσα, με αυστηρό υπηρεσιακό ύφος, ακριβή μνεία σχετικών άρθρων του Ν. 4412/2016 και σαφή διάρθρωση (Κεφαλίδα Φορέα, Θέμα, Σχετικά, Αιτιολογικό/Κείμενο, Απόφαση/Πόρισμα, Υπογραφές).
Μην χρησιμοποιείς markdown σύμβολα όπως ** ή ###, εκτός από καθαρή αρίθμηση και κεφαλαιογράμματα τμήματα, ώστε το κείμενο να επικολλάται και να εξάγεται απευθείας σε Word.`;

      const prompt = `Σύνταξε το ακόλουθο επίσημο έγγραφο: "${documentType}"

ΣΤΟΙΧΕΙΑ ΦΟΡΕΑ / ΥΠΗΡΕΣΙΑΣ:
- Φορέας: ${organization?.name || project.authority || "Τεχνική Υπηρεσία"}
- Διεύθυνση: ${organization?.address || "—"}
- ΑΦΜ: ${organization?.afm || "—"}
- Επιβλέπων Μηχανικός: ${project.supervisor || organization?.defaultSupervisor || "—"}
- Προϊστάμενος Διευθύνουσας Υπηρεσίας: ${organization?.departmentHead || "—"}

ΣΤΟΙΧΕΙΑ ΕΡΓΟΥ:
- Τίτλος Έργου: ${project.title}
- Κωδικός ΚΗΜΔΗΣ / ΑΔΑΜ: ${project.khmdisCode || "—"}
- Αριθμός Διακήρυξης / ΕΣΗΔΗΣ: ${project.esidisCode || "—"}
- CPV: ${project.cpv || "—"}
- Ανάδοχος: ${project.contractor || "Δεν έχει οριστεί / Υπό ανάθεση"} (ΑΦΜ: ${project.contractorAfm || "—"})
- Προϋπολογισμός Μελέτης (χωρίς ΦΠΑ): ${(financialSummary?.studyTotalNet ?? project.studyBudget ?? 0).toLocaleString("el-GR")} €
- Έκπτωση Αναδόχου: ${project.discountPercent}%
- Συμβατικό Ποσό (χωρίς ΦΠΑ): ${financialSummary?.contractNet?.toLocaleString("el-GR") || "—"} €
- Φ.Π.Α.: ${project.vatPercent}%
- Συμβατική Διάρκεια: ${project.durationDays} ημέρες
- Ημερομηνία Υπογραφής Σύμβασης: ${project.contractDate}
- Προβλεπόμενη Λήξη Σύμβασης: ${project.endDate}
- Πιστοποιημένη Πρόοδος: ${financialSummary?.certifiedPercent ?? 0}% (${financialSummary?.certifiedNet?.toLocaleString("el-GR") || "0"} € χωρίς ΦΠΑ)

ΕΙΔΙΚΕΣ ΟΔΗΓΙΕΣ / ΠΡΑΓΜΑΤΙΚΑ ΠΕΡΙΣΤΑΤΙΚΑ ΧΡΗΣΤΗ:
${customNotes || "Δεν προστέθηκαν επιπλέον παρατηρήσεις. Χρησιμοποίησε τυπικές νόμιμες διατυπώσεις του Ν. 4412/2016."}

Απαίτησε πληρότητα, ακρίβεια σε άρθρα του Ν. 4412/2016 (όπως άρθρα 152, 156, 168, 170, 172 ανάλογα με το έγγραφο) και καθαρό χώρο υπογραφών στο τέλος.`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction,
        },
      });

      const content = response.text?.trim() || "";
      if (!content) {
        return res.status(502).json({ error: "Δεν επεστράφη περιεχόμενο από το σύστημα." });
      }
      res.json({ content });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Tender / Specification Analyzer (Διακήρυξη & ΕΣΥ)
  app.post("/api/ai/analyze-tender", async (req, res) => {
    try {
      const { tenderText } = req.body ?? {};
      if (!tenderText || typeof tenderText !== "string" || tenderText.trim().length < 20) {
        return res.status(400).json({ error: "Επικολλήστε τουλάχιστον 20 χαρακτήρες κειμένου διακήρυξης ή ΕΣΥ." });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Ανάλυσε το παρακάτω απόσπασμα διακήρυξης / τεχνικής περιγραφής δημοσίου έργου (Ν. 4412/2016) στα ελληνικά και εξήγαγε όλα τα κρίσιμα στοιχεία, προθεσμίες, εγγυήσεις, απαιτήσεις και παγίδες αποκλεισμού:\n\n${tenderText}`,
        config: {
          systemInstruction:
            "Είσαι ειδικός αναλυτής δημοσίων διαγωνισμών (ΕΣΗΔΗΣ / Ν. 4412/2016). Επέστρεψε αυστηρά δομημένο JSON στα ελληνικά με πρακτικές και ακριβείς παρατηρήσεις.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: "Σύντομη σύνοψη αντικειμένου και φύσης του έργου σε 2-3 προτάσεις.",
              },
              estimatedBudget: {
                type: Type.STRING,
                description: "Εκτιμώμενη αξία / προϋπολογισμός με ή χωρίς ΦΠΑ όπως αναφέρεται, αλλιώς 'Δεν προσδιορίζεται ρητά'.",
              },
              awardCriterion: {
                type: Type.STRING,
                description: "Κριτήριο ανάθεσης (π.χ. Πλέον συμφέρουσα από οικονομική άποψη προσφορά βάσει τιμής).",
              },
              guaranteeParticipation: {
                type: Type.STRING,
                description: "Εγγύηση συμμετοχής (συνήθως 2% ή απαλλαγή).",
              },
              guaranteePerformance: {
                type: Type.STRING,
                description: "Εγγύηση καλής εκτέλεσης (συνήθως 4% ή 5%).",
              },
              deadlines: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Λίστα κρίσιμων ημερομηνιών και προθεσμιών.",
              },
              requiredQualifications: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Απαιτούμενες τάξεις ΜΕΕΠ/ΜΗΕΕΔΕ, ISO, τεχνική ικανότητα και προσωπικό.",
              },
              risksAndTraps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Πιθανές παγίδες, λόγοι αποκλεισμού, ασυνήθιστοι όροι ΕΣΥ ή ρήτρες καθυστέρησης.",
              },
              submissionChecklist: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Λίστα ελέγχου δικαιολογητικών φακέλου προσφοράς (ΕΕΕΣ, Εγγυητική, Οικονομική Προσφορά κ.λπ.).",
              },
            },
            required: [
              "summary",
              "estimatedBudget",
              "awardCriterion",
              "guaranteeParticipation",
              "guaranteePerformance",
              "deadlines",
              "requiredQualifications",
              "risksAndTraps",
              "submissionChecklist",
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. AI Bill of Quantities Extractor (Εξαγωγή Άρθρων Προϋπολογισμού / Επιμέτρησης)
  app.post("/api/ai/extract-boq", async (req, res) => {
    try {
      const { rawText } = req.body ?? {};
      if (!rawText || typeof rawText !== "string" || rawText.trim().length < 10) {
        return res.status(400).json({ error: "Εισάγετε κείμενο εργασιών ή πίνακα τιμολογίου για εξαγωγή." });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Μετάτρεψε το παρακάτω κείμενο εργασιών / προϋπολογισμού σε δομημένα άρθρα τιμολογίου δημοσίου έργου (με κωδικό άρθρου, περιγραφή, μονάδα μέτρησης όπως m2, m3, kg, μ.μ., τεμ., ποσότητα και τιμή μονάδας σε ευρώ):\n\n${rawText}`,
        config: {
          systemInstruction:
            "Είσαι μηχανικός σύνταξης προϋπολογισμών δημοσίων έργων (ΑΤΟΕ/ΑΤΥΕ/ΕΤΕΠ). Αν λείπει κωδικός άρθρου, δημιούργησε έναν ρεαλιστικό (π.χ. ΕΡΓ-01). Αν λείπει ποσότητα ή τιμή, βάλε 1 ή εκτιμώμενη τιμή 0.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                code: { type: Type.STRING },
                description: { type: Type.STRING },
                unit: { type: Type.STRING },
                contractQty: { type: Type.NUMBER },
                unitPrice: { type: Type.NUMBER },
              },
              required: ["code", "description", "unit", "contractQty", "unitPrice"],
            },
          },
        },
      });

      const items = JSON.parse((response.text ?? "[]").trim());
      res.json({ items });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Vite middleware in development, static assets in production
  if (process.env.NODE_ENV !== "production") {
    const vitePromise = import("vite")
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: "spa",
        })
      )
      .catch((err) => {
        console.error("Failed to initialize Vite middleware:", err);
        process.exit(1);
      });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
