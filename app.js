/* ==========================================================================
   Công cụ Ôn thi HK1 Lớp 12 & Tự Kiểm Nghiệm Câu Hỏi — Chuẩn THPT 2025
   Application Engine (app.js) — Zero external dependencies, Offline-ready
   ========================================================================== */
(function () {
  "use strict";

  var STORAGE_KEY = "hk1_12_study_state_v1";
  var LETTERS = ["A", "B", "C", "D"];
  var STMT_LABELS = ["a", "b", "c", "d"];
  // Bộ GD&ĐT 2025 Official Progressive Scoring for 4-statement Đúng/Sai questions:
  // 0 correct = 0.00đ | 1 correct = 0.10đ | 2 correct = 0.25đ | 3 correct = 0.50đ | 4 correct = 1.00đ
  var TF_PROGRESSIVE_POINTS = [0, 0.10, 0.25, 0.50, 1.00];

  var SUBJECT_META = {
    anh12: {
      id: "anh12",
      name: "Tiếng Anh 12",
      color: "#2563eb",
      badgeClass: "badge-anh12",
      defaultExamPreset: "anh12-thpt2025"
    },
    su12: {
      id: "su12",
      name: "Lịch sử 12",
      color: "#dc2626",
      badgeClass: "badge-su12",
      defaultExamPreset: "su12-thpt2025"
    },
    ktpl12: {
      id: "ktpl12",
      name: "GDKT & Pháp luật 12",
      color: "#059669",
      badgeClass: "badge-ktpl12",
      defaultExamPreset: "ktpl12-thpt2025"
    }
  };

  /* ------------------------------------------------------------------------
     1. Pure Utilities: XSS Escaping, Rich Formatting, Accent Folding, Scoring
     ------------------------------------------------------------------------ */

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeSearchText(value) {
    var str = String(value == null ? "" : value).toLowerCase();
    str = str.replace(/[đĐ]/g, "d");
    if (typeof str.normalize === "function") {
      str = str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    return str.replace(/\s+/g, " ").trim();
  }

  /**
   * Strips accidental "A. " / "B) " prefixes on MCQ options while preserving
   * genuine abbreviations/names such as "C. difficile", "A. Lincoln", "C. Mác".
   */
  function cleanMcqOptions(rawOptions) {
    if (!Array.isArray(rawOptions)) return ["", "", "", ""];
    var list = rawOptions.slice(0, 4).map(function (item) {
      return String(item == null ? "" : item).trim();
    });
    while (list.length < 4) list.push("");

    var positionalMatches = 0;
    for (var i = 0; i < 4; i++) {
      var m = list[i].match(/^\s*([A-Da-d])\s*([\.\)\:])\s+([\s\S]+)$/);
      if (m && m[1].toUpperCase() === LETTERS[i]) {
        positionalMatches++;
      }
    }

    return list.map(function (opt, idx) {
      if (!opt) return "";
      if (positionalMatches >= 3) {
        var pm = opt.match(/^\s*([A-Da-d])\s*([\.\)\:])\s+([\s\S]+)$/);
        if (pm && pm[1].toUpperCase() === LETTERS[idx]) {
          return pm[3].trim();
        }
      }
      // Always strip unambiguous parenthesis prefixes like "A) ..."
      var parenMatch = opt.match(/^\s*[A-Da-d]\)\s+([\s\S]+)$/);
      if (parenMatch) return parenMatch[1].trim();

      // For isolated "A. ...", preserve single-word species/initials ("C. difficile", "A. Lincoln", "C. Mác")
      var dotMatch = opt.match(/^\s*([A-D])\.\s+([\s\S]+)$/);
      if (dotMatch) {
        var rest = dotMatch[2].trim();
        var words = rest.split(/\s+/);
        // Preserve 1-word proper surname / taxonomic epithet or known historical initials
        if (words.length <= 1) return opt;
        if (/^(?:[A-ZĐ]\.\s*)*[A-ZĐ][a-zA-ZÀ-ỹ-]+(?:\s+(?:và|&)\s+|\s*$)/.test(rest)) {
          return opt;
        }
        if (/^[a-z]{3,24}\b/.test(rest) && words.length <= 2) {
          return opt;
        }
        if (words.length >= 3 && dotMatch[1] === LETTERS[idx]) {
          return rest;
        }
      }
      return opt;
    });
  }

  /**
   * Safely formats escaped text:
   * - Protects numbered cloze blanks `(1)______`, `**(18)______**` and standalone `_______`
   *   so `__underline__` never collides with fill-in-the-blank underscores.
   * - Renders `**bold**` and `__underline__` safely after `escapeHtml`.
   * - Converts `\n` line breaks (or paragraphs when `preserveParagraphs` is true).
   */
  function formatRichText(raw, opts) {
    var options = opts || {};
    var activeBlank = options.activeBlankNum != null ? String(options.activeBlankNum) : null;
    var safe = escapeHtml(raw == null ? "" : raw);
    var tokens = [];

    function stash(htmlFragment) {
      var key = "\u0001HK1TOK" + tokens.length + "\u0002";
      tokens.push(htmlFragment);
      return key;
    }

    function makeClozeSpan(numStr, rawDisplay) {
      var isAct = activeBlank && String(numStr) === activeBlank;
      var cls = "cloze-blank" + (isAct ? " is-active-blank" : "");
      return stash('<span class="' + cls + '" data-blank="' + escapeHtml(numStr) + '">' + rawDisplay + "</span>");
    }

    // 1. Protect **(1)______** or **(18) ______**
    safe = safe.replace(/\*\*\((\d{1,3})\)\s*(_{2,})\*\*/g, function (_, num, underscores) {
      return makeClozeSpan(num, "(" + num + ")" + underscores);
    });

    // 2. Protect **(1)** ______
    safe = safe.replace(/\*\*\((\d{1,3})\)\*\*\s*(_{2,})/g, function (_, num, underscores) {
      return makeClozeSpan(num, "(" + num + ")" + underscores);
    });

    // 3. Protect (1)______ or [1]______
    safe = safe.replace(/[\(\[](\d{1,3})[\)\]]\s*(_{2,})/g, function (_, num, underscores) {
      return makeClozeSpan(num, "(" + num + ")" + underscores);
    });

    // 4. Protect **(18)** numbered markers in passages
    if (options.isPassage) {
      safe = safe.replace(/\*\*\((\d{1,3})\)\*\*/g, function (_, num) {
        return makeClozeSpan(num, "(" + num + ")");
      });
    }

    // 5. Protect standalone blank lines of 3+ underscores (e.g. "We _________ an online survey")
    safe = safe.replace(/_{3,}/g, function (underscores) {
      return stash('<span class="blank-line">' + underscores + "</span>");
    });

    // 6. Format __underline__ (non-underscore text inside double underscores)
    safe = safe.replace(/__([^\n_]+?)__/g, '<u class="rich-underline">$1</u>');

    // 7. Format **bold**
    safe = safe.replace(/\*\*([^\n*]+?)\*\*/g, "<strong>$1</strong>");

    // 7b. Format single-asterisk *italics* (e.g. *(Adapted from: ...)* in passages),
    // leaving standalone * (e.g. "2 * 3") and protected tokens untouched
    safe = safe.replace(/(^|[^*])\*([^\s*\n](?:[^\n*]*?[^\s*\n])?)\*(?!\*)/g, "$1<em>$2</em>");

    // 8. Restore protected tokens
    safe = safe.replace(/\u0001HK1TOK(\d+)\u0002/g, function (_, idx) {
      return tokens[Number(idx)] || "";
    });

    // 9. Format line breaks / paragraphs
    var normalizedLines = safe.replace(/\r\n/g, "\n");
    if (options.preserveParagraphs) {
      var paras = normalizedLines.split(/\n{2,}/);
      return paras
        .map(function (p) {
          var trimmed = p.trim();
          if (!trimmed) return "";
          return "<p>" + trimmed.replace(/\n/g, "<br />") + "</p>";
        })
        .filter(Boolean)
        .join("");
    }

    return normalizedLines.replace(/\n/g, "<br />");
  }

  /**
   * Pure Bộ GD&ĐT 2025 progressive scorer for 4-statement True/False questions:
   * 1/4 = 0.10đ, 2/4 = 0.25đ, 3/4 = 0.50đ, 4/4 = 1.00đ (0/4 = 0.00đ).
   */
  function scoreTrueFalseQuestion(question, userChoices) {
    var stmts = Array.isArray(question && question.statements) ? question.statements : [];
    var choices = userChoices || {};
    var correctCount = 0;
    var answeredCount = 0;

    var details = stmts.map(function (stmt, idx) {
      var lbl = String(stmt.label || STMT_LABELS[idx] || idx).toLowerCase();
      var rawChoice;
      if (Object.prototype.hasOwnProperty.call(choices, lbl)) {
        rawChoice = choices[lbl];
      } else if (Object.prototype.hasOwnProperty.call(choices, idx)) {
        rawChoice = choices[idx];
      } else {
        rawChoice = null;
      }

      var chosen = typeof rawChoice === "boolean" ? rawChoice : null;
      var expected = Boolean(stmt.answer);
      var isAnswered = chosen !== null;
      var isCorrect = isAnswered && chosen === expected;

      if (isAnswered) answeredCount++;
      if (isCorrect) correctCount++;

      return {
        label: lbl,
        chosen: chosen,
        expected: expected,
        refAnswer: typeof stmt.refAnswer === "boolean" ? stmt.refAnswer : null,
        hasRefDiscrepancy: typeof stmt.refAnswer === "boolean" && stmt.refAnswer !== expected,
        isAnswered: isAnswered,
        isCorrect: isCorrect,
        explanation: stmt.explanation || ""
      };
    });

    var clampedCorrect = Math.max(0, Math.min(4, correctCount));
    var points = stmts.length === 4
      ? TF_PROGRESSIVE_POINTS[clampedCorrect]
      : (stmts.length > 0 ? Math.round((correctCount / stmts.length) * 100) / 100 : 0);

    return {
      correctCount: correctCount,
      answeredCount: answeredCount,
      totalStatements: stmts.length,
      allAnswered: stmts.length > 0 && answeredCount === stmts.length,
      isPerfect: stmts.length > 0 && correctCount === stmts.length,
      points: points,
      maxPoints: 1.0,
      details: details
    };
  }

  /**
   * Builds a deterministic or randomized 4-option permutation for an MCQ,
   * accurately remapping `answerIndex` and `refAnswerIndex`.
   */
  function buildShuffledMcq(question, permOrRng) {
    var options = Array.isArray(question && question.options) ? question.options : ["", "", "", ""];
    var perm;

    if (Array.isArray(permOrRng) && permOrRng.length === 4) {
      perm = permOrRng.slice();
    } else if (permOrRng === false) {
      perm = [0, 1, 2, 3];
    } else {
      var rng = typeof permOrRng === "function" ? permOrRng : Math.random;
      perm = [0, 1, 2, 3];
      for (var i = perm.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        if (j < 0) j = 0;
        if (j > i) j = i;
        var tmp = perm[i];
        perm[i] = perm[j];
        perm[j] = tmp;
      }
    }

    var origToDisplay = [0, 0, 0, 0];
    var displayOptions = perm.map(function (origIdx, dIdx) {
      origToDisplay[origIdx] = dIdx;
      return {
        displayIndex: dIdx,
        origIndex: origIdx,
        letter: LETTERS[dIdx],
        origLetter: LETTERS[origIdx],
        text: options[origIdx] != null ? String(options[origIdx]) : ""
      };
    });

    var ansOrig = typeof question.answerIndex === "number" ? question.answerIndex : 0;
    var refOrig = typeof question.refAnswerIndex === "number" &&
      question.refAnswerIndex >= 0 &&
      question.refAnswerIndex < 4
      ? question.refAnswerIndex
      : null;

    return {
      perm: perm,
      origToDisplay: origToDisplay,
      displayToOrig: perm.slice(),
      displayOptions: displayOptions,
      shuffledAnswerIndex: origToDisplay[ansOrig],
      shuffledRefAnswerIndex: refOrig !== null ? origToDisplay[refOrig] : null
    };
  }

  function shuffleArray(items, rngFn) {
    var rng = typeof rngFn === "function" ? rngFn : Math.random;
    var copy = items.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function formatScoreVN(num) {
    var val = Number(num || 0);
    return val.toFixed(2).replace(".", ",");
  }

  function formatDuration(totalSeconds) {
    var sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? "0" + m : String(m)) + ":" + (s < 10 ? "0" + s : String(s));
  }

  function extractQuestionNumber(numberLabel) {
    var m = String(numberLabel || "").match(/\b(\d{1,3})\b/);
    return m ? Number(m[1]) : null;
  }

  /* ------------------------------------------------------------------------
     2. Catalog Normalization & Aggregation (7 Parts -> 3 Subjects)
     ------------------------------------------------------------------------ */

  function normalizePassageObject(rawPassage, passageId, topicId, partId) {
    if (!rawPassage) return null;
    if (typeof rawPassage === "string") {
      return {
        id: passageId,
        topicId: topicId,
        partId: partId,
        title: "Bài đọc / Đoạn văn (" + passageId + ")",
        instruction: "",
        body: rawPassage
      };
    }
    return {
      id: passageId,
      topicId: topicId,
      partId: partId,
      title: String(rawPassage.title || rawPassage.heading || "Bài đọc / Đoạn văn"),
      instruction: String(rawPassage.instruction || rawPassage.prompt || rawPassage.rubric || ""),
      body: String(rawPassage.body || rawPassage.text || rawPassage.content || "")
    };
  }

  function normalizeStatement(rawStmt, idx) {
    var s = rawStmt || {};
    var fallbackLabel = STMT_LABELS[idx] || String(idx + 1);
    var cleanLabel = String(s.label || fallbackLabel).toLowerCase().replace(/[^a-d]/g, "") || fallbackLabel;
    // Strip accidental leading "a) " or duplicate "b) b) " prefixes in statement text
    var rawText = String(s.text || s.stem || "").trim();
    var cleanText = rawText.replace(/^(?:[a-dA-D]\s*[\)\.]\s+)+/, "").trim();
    return {
      label: cleanLabel,
      text: cleanText,
      answer: Boolean(s.answer),
      refAnswer: typeof s.refAnswer === "boolean" ? s.refAnswer : null,
      explanation: String(s.explanation || "").trim()
    };
  }

  function buildCatalog(rawDataArray) {
    var rawParts = Array.isArray(rawDataArray) ? rawDataArray.slice() : [];
    rawParts.sort(function (a, b) {
      return (Number(a && a.order) || 999) - (Number(b && b.order) || 999);
    });

    var subjectsMap = {};
    var subjectsOrder = ["anh12", "su12", "ktpl12"];
    var parts = [];
    var topics = [];
    var questions = [];
    var questionsById = {};
    var topicsById = {};
    var passagesByScopedKey = {};
    var passagesByPartKey = {};
    var passagesByRawId = {};
    var passageSiblingsMap = {};
    var seenIds = {};

    var stats = {
      totalParts: 0,
      totalTopics: 0,
      totalQuestions: 0,
      totalMcq: 0,
      totalTrueFalse: 0,
      totalStatements: 0,
      totalPromptUnits: 0,
      totalPassages: 0,
      correctedKeyCount: 0,
      flawedQuestionCount: 0,
      verifiedCount: 0,
      totalAuditFindings: 0
    };

    rawParts.forEach(function (rawPart, pIdx) {
      if (!rawPart || typeof rawPart !== "object") return;
      var partId = String(rawPart.partId || "part-" + (pIdx + 1));
      var subjectId = String(rawPart.subjectId || "other");
      var presetMeta = SUBJECT_META[subjectId] || {
        id: subjectId,
        name: String(rawPart.subjectName || subjectId),
        color: String(rawPart.subjectColor || "#2563eb"),
        badgeClass: "badge-neutral",
        defaultExamPreset: "custom"
      };

      if (subjectsOrder.indexOf(subjectId) === -1) {
        subjectsOrder.push(subjectId);
      }

      if (!subjectsMap[subjectId]) {
        subjectsMap[subjectId] = {
          id: subjectId,
          name: presetMeta.name,
          color: String(rawPart.subjectColor || presetMeta.color),
          badgeClass: presetMeta.badgeClass,
          defaultExamPreset: presetMeta.defaultExamPreset,
          parts: [],
          topics: [],
          questions: [],
          mcqCount: 0,
          tfCount: 0,
          passageCount: 0,
          correctedKeyCount: 0,
          flawedQuestionCount: 0
        };
      }

      var subjObj = subjectsMap[subjectId];
      var partObj = {
        partId: partId,
        order: Number(rawPart.order) || (pIdx + 1) * 10,
        subjectId: subjectId,
        subjectName: subjObj.name,
        subjectColor: subjObj.color,
        sourceDoc: String(rawPart.sourceDoc || rawPart.title || partId),
        topics: []
      };

      // Support optional part-level passages dictionary
      if (rawPart.passages && typeof rawPart.passages === "object") {
        Object.keys(rawPart.passages).forEach(function (pid) {
          var normP = normalizePassageObject(rawPart.passages[pid], pid, null, partId);
          if (normP) {
            passagesByPartKey[partId + "::" + pid] = normP;
            if (!passagesByRawId[pid]) passagesByRawId[pid] = normP;
          }
        });
      }

      var rawTopics = Array.isArray(rawPart.topics) ? rawPart.topics : [];
      rawTopics.forEach(function (rawTopic, tIdx) {
        if (!rawTopic || typeof rawTopic !== "object") return;
        var topicId = String(rawTopic.id || partId + "-t" + (tIdx + 1));
        var topicPassages = {};
        var rawPassages = rawTopic.passages && typeof rawTopic.passages === "object" ? rawTopic.passages : {};

        Object.keys(rawPassages).forEach(function (pid) {
          var normP = normalizePassageObject(rawPassages[pid], pid, topicId, partId);
          if (normP) {
            topicPassages[pid] = normP;
            passagesByScopedKey[topicId + "::" + pid] = normP;
            passagesByPartKey[partId + "::" + pid] = normP;
            if (!passagesByRawId[pid]) passagesByRawId[pid] = normP;
            stats.totalPassages++;
            subjObj.passageCount++;
          }
        });

        var topicObj = {
          id: topicId,
          partId: partId,
          subjectId: subjectId,
          subjectName: subjObj.name,
          subjectColor: subjObj.color,
          badgeClass: subjObj.badgeClass,
          sourceDoc: partObj.sourceDoc,
          title: String(rawTopic.title || "Chuyên đề " + (tIdx + 1)),
          summary: String(rawTopic.summary || ""),
          keyPoints: Array.isArray(rawTopic.keyPoints)
            ? rawTopic.keyPoints.map(function (kp) { return String(kp || "").trim(); }).filter(Boolean)
            : [],
          passages: topicPassages,
          questions: [],
          mcqCount: 0,
          tfCount: 0,
          auditCount: 0
        };

        var rawQuestions = Array.isArray(rawTopic.questions) ? rawTopic.questions : [];
        rawQuestions.forEach(function (rawQ, qIdx) {
          if (!rawQ || typeof rawQ !== "object") return;
          var baseId = String(rawQ.id || topicId + "-q" + (qIdx + 1));
          var qId = baseId;
          if (seenIds[qId]) {
            var suffix = 2;
            while (seenIds[baseId + "-dup" + suffix]) suffix++;
            qId = baseId + "-dup" + suffix;
          }
          seenIds[qId] = true;

          var format = rawQ.format === "true_false" || Array.isArray(rawQ.statements)
            ? "true_false"
            : "mcq";

          var rawAudit = rawQ.audit && typeof rawQ.audit === "object"
            ? rawQ.audit
            : { status: "verified", note: "" };
          var auditStatus = String(rawAudit.status || "verified");
          if (auditStatus !== "corrected_key" && auditStatus !== "flawed_question") {
            auditStatus = "verified";
          }
          var auditNote = String(rawAudit.note || "").trim();

          var cleanCog = String(rawQ.cognitiveLevel || rawQ.level || "")
            .replace(/^\[|\]$/g, "")
            .trim();

          var passageId = rawQ.passageId ? String(rawQ.passageId) : null;
          var inlinePassage = null;
          if (rawQ.passage) {
            inlinePassage = normalizePassageObject(rawQ.passage, passageId || (qId + "-passage"), topicId, partId);
          }

          var options = [];
          var answerIndex = 0;
          var refAnswerIndex = null;
          var statements = [];
          var hasRefDiscrepancy = false;

          if (format === "mcq") {
            options = cleanMcqOptions(rawQ.options);
            answerIndex = typeof rawQ.answerIndex === "number" && rawQ.answerIndex >= 0 && rawQ.answerIndex < 4
              ? rawQ.answerIndex
              : 0;
            refAnswerIndex = typeof rawQ.refAnswerIndex === "number" && rawQ.refAnswerIndex >= 0 && rawQ.refAnswerIndex < 4
              ? rawQ.refAnswerIndex
              : null;
            hasRefDiscrepancy = refAnswerIndex !== null && refAnswerIndex !== answerIndex;
          } else {
            var rawStmts = Array.isArray(rawQ.statements) ? rawQ.statements : [];
            statements = rawStmts.slice(0, 4).map(normalizeStatement);
            hasRefDiscrepancy = statements.some(function (s) {
              return s.refAnswer !== null && s.refAnswer !== s.answer;
            });
          }

          // Upgrade status defensively if a reference key discrepancy exists but status was left verified
          if (hasRefDiscrepancy && auditStatus === "verified") {
            auditStatus = "corrected_key";
          }

          var scopedPassageKey = passageId ? (topicId + "::" + passageId) : null;
          var qObj = {
            id: qId,
            topicId: topicId,
            topicTitle: topicObj.title,
            partId: partId,
            sourceDoc: partObj.sourceDoc,
            subjectId: subjectId,
            subjectName: subjObj.name,
            subjectColor: subjObj.color,
            badgeClass: subjObj.badgeClass,
            numberLabel: String(rawQ.numberLabel || rawQ.label || "Câu " + (qIdx + 1)),
            questionNumber: extractQuestionNumber(rawQ.numberLabel || ""),
            format: format,
            passageId: passageId,
            scopedPassageKey: scopedPassageKey,
            inlinePassage: inlinePassage,
            cognitiveLevel: cleanCog,
            stem: String(rawQ.stem || rawQ.question || "").trim(),
            options: options,
            answerIndex: answerIndex,
            refAnswerIndex: refAnswerIndex,
            statements: statements,
            explanation: String(rawQ.explanation || "").trim(),
            hasRefDiscrepancy: hasRefDiscrepancy,
            audit: {
              status: auditStatus,
              note: auditNote
            },
            searchBlob: ""
          };

          // Pre-build normalized Vietnamese accent-insensitive search index blob
          var searchPieces = [
            qObj.id,
            qObj.numberLabel,
            qObj.subjectName,
            qObj.sourceDoc,
            qObj.topicTitle,
            qObj.cognitiveLevel,
            qObj.stem,
            qObj.explanation,
            auditNote
          ];
          if (format === "mcq") {
            searchPieces = searchPieces.concat(options);
          } else {
            statements.forEach(function (s) {
              searchPieces.push(s.text, s.explanation);
            });
          }
          qObj.searchBlob = normalizeSearchText(searchPieces.join(" "));

          if (scopedPassageKey) {
            if (!passageSiblingsMap[scopedPassageKey]) {
              passageSiblingsMap[scopedPassageKey] = [];
            }
            passageSiblingsMap[scopedPassageKey].push(qObj);
          }

          topicObj.questions.push(qObj);
          subjObj.questions.push(qObj);
          questions.push(qObj);
          questionsById[qId] = qObj;

          stats.totalQuestions++;
          if (format === "mcq") {
            stats.totalMcq++;
            stats.totalPromptUnits += 1;
            topicObj.mcqCount++;
            subjObj.mcqCount++;
          } else {
            stats.totalTrueFalse++;
            stats.totalStatements += statements.length;
            stats.totalPromptUnits += statements.length;
            topicObj.tfCount++;
            subjObj.tfCount++;
          }

          if (auditStatus === "corrected_key") {
            stats.correctedKeyCount++;
            subjObj.correctedKeyCount++;
            topicObj.auditCount++;
          } else if (auditStatus === "flawed_question") {
            stats.flawedQuestionCount++;
            subjObj.flawedQuestionCount++;
            topicObj.auditCount++;
          } else {
            stats.verifiedCount++;
          }
        });

        partObj.topics.push(topicObj);
        subjObj.topics.push(topicObj);
        topics.push(topicObj);
        topicsById[topicId] = topicObj;
        stats.totalTopics++;
      });

      subjObj.parts.push(partObj);
      parts.push(partObj);
      stats.totalParts++;
    });

    stats.totalAuditFindings = stats.correctedKeyCount + stats.flawedQuestionCount;

    var subjects = subjectsOrder
      .map(function (sid) { return subjectsMap[sid]; })
      .filter(Boolean);

    function getPassageForQuestion(q) {
      if (!q) return null;
      if (q.inlinePassage) return q.inlinePassage;
      if (!q.passageId) return null;
      return (
        passagesByScopedKey[q.topicId + "::" + q.passageId] ||
        passagesByPartKey[q.partId + "::" + q.passageId] ||
        passagesByRawId[q.passageId] ||
        null
      );
    }

    function getPassageSiblings(q) {
      if (!q || !q.scopedPassageKey) return [];
      return passageSiblingsMap[q.scopedPassageKey] || [];
    }

    return {
      parts: parts,
      subjects: subjects,
      subjectsMap: subjectsMap,
      topics: topics,
      topicsById: topicsById,
      questions: questions,
      questionsById: questionsById,
      passagesByScopedKey: passagesByScopedKey,
      passagesByRawId: passagesByRawId,
      getPassageForQuestion: getPassageForQuestion,
      getPassageSiblings: getPassageSiblings,
      stats: stats
    };
  }

  /* ------------------------------------------------------------------------
     3. Persistent User Progress & Audit Notes State (localStorage)
     ------------------------------------------------------------------------ */

  function createDefaultState() {
    return {
      version: 1,
      theme: "light",
      records: {},       // { [qid]: { attempts, correct, wrong, lastResult, lastPoints, maxPoints, updatedAt } }
      mistakes: {},      // { [qid]: { wrongCount, lastWrongAt } }
      bookmarks: {},     // { [qid]: true }
      personalAudit: {}, // { [qid]: { status: "verified_by_me"|"questioned"|"", note: "", updatedAt } }
      examHistory: []    // [{ id, title, subjectId, score10, earnedPoints, maxPoints, totalQuestions, durationSec, finishedAt }]
    };
  }

  var memoryStorageFallback = null;

  function loadPersistedState() {
    var base = createDefaultState();
    try {
      var raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : memoryStorageFallback;
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return base;
      return {
        version: 1,
        theme: parsed.theme === "dark" ? "dark" : "light",
        records: parsed.records && typeof parsed.records === "object" ? parsed.records : {},
        mistakes: parsed.mistakes && typeof parsed.mistakes === "object" ? parsed.mistakes : {},
        bookmarks: parsed.bookmarks && typeof parsed.bookmarks === "object" ? parsed.bookmarks : {},
        personalAudit: parsed.personalAudit && typeof parsed.personalAudit === "object" ? parsed.personalAudit : {},
        examHistory: Array.isArray(parsed.examHistory) ? parsed.examHistory.slice(0, 30) : []
      };
    } catch (_) {
      return base;
    }
  }

  function savePersistedState(st) {
    var serialized = JSON.stringify(st);
    memoryStorageFallback = serialized;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch (_) {
      // Ignore quota errors in restricted sandboxes
    }
  }

  /* ------------------------------------------------------------------------
     4. Application Runtime State
     ------------------------------------------------------------------------ */

  var catalog = buildCatalog(typeof window !== "undefined" ? window.HK1_DATA : []);
  var userState = loadPersistedState();

  var ui = {
    view: "dashboard", // "dashboard" | "practice" | "audit" | "exam" | "topics" | "mistakes"

    practice: {
      filters: {
        subjectId: "all",
        partId: "all",
        topicId: "all",
        format: "all", // "all" | "mcq" | "true_false" | "passage" | "audit_flagged"
        status: "all", // "all" | "unanswered" | "mistakes" | "bookmarked" | "personal_questioned"
        limit: 0,      // 0 = all
        shuffleQuestions: false,
        shuffleOptions: false
      },
      customQueueIds: null, // optional explicit list of question IDs (e.g. from search or mistake bank)
      customQueueLabel: "",
      queue: [],            // array of question IDs
      currentIndex: 0,
      optionPerms: {},      // { [qid]: [0,1,2,3] }
      mcqAnswers: {},       // { [qid]: origIndex }
      tfDrafts: {},         // { [qid]: { a: bool, b: bool, c: bool, d: bool } }
      graded: {},           // { [qid]: true }
      openNoteEditor: {},   // { [qid]: true }
      passageCollapsed: false
    },

    audit: {
      filterMode: "all_findings", // "all_findings" | "corrected_key" | "flawed_question" | "personal" | "all_questions"
      subjectId: "all",
      topicId: "all",
      query: "",
      blindMode: false,
      blindRevealed: {},   // { [qid]: true }
      blindMcqChoice: {},  // { [qid]: origIdx }
      blindTfChoice: {},   // { [qid]: { a, b, c, d } }
      openNoteEditor: {},  // { [qid]: true }
      pageLimit: 40
    },

    exam: {
      status: "lobby", // "lobby" | "active" | "finished"
      presetId: "",
      title: "",
      subjectId: "",
      durationMinutes: 50,
      remainingSeconds: 3000,
      startedAt: 0,
      elapsedSeconds: 0,
      timerId: null,
      mcqIds: [],
      tfIds: [],
      allIds: [],
      currentIndex: 0,
      optionPerms: {},
      mcqAnswers: {}, // { [qid]: origIndex }
      tfAnswers: {},  // { [qid]: { a, b, c, d } }
      flagged: {},    // { [qid]: true }
      result: null,
      reviewFilter: "all", // "all" | " imperfect" | "flagged" | "audit"
      customConfig: {
        subjectId: "su12",
        mcqCount: 24,
        tfCount: 4,
        minutes: 50
      }
    },

    topicsView: {
      subjectId: "all",
      partId: "all",
      expandedPassages: {} // { [topicId]: true }
    },

    mistakesView: {
      tab: "mistakes", // "mistakes" | "bookmarks" | "personal_audit"
      subjectId: "all",
      revealed: {}
    },

    search: {
      isOpen: false,
      query: "",
      subjectFilter: "all"
    }
  };

  /* ------------------------------------------------------------------------
     5. Analytics & Progress Recording Helpers
     ------------------------------------------------------------------------ */

  function computeUserAnalytics() {
    var practicedQuestions = 0;
    var practicedPromptUnits = 0;
    var totalEarnedPoints = 0;
    var totalMaxPoints = 0;
    var perfectQuestions = 0;

    catalog.questions.forEach(function (q) {
      var rec = userState.records[q.id];
      if (!rec || !rec.attempts) return;
      practicedQuestions++;
      practicedPromptUnits += q.format === "true_false" ? q.statements.length : 1;
      var maxPts = q.format === "true_false" ? 1.0 : 0.25;
      var lastPts = typeof rec.lastPoints === "number" ? rec.lastPoints : (rec.lastResult === "correct" ? maxPts : 0);
      totalEarnedPoints += lastPts;
      totalMaxPoints += maxPts;
      if (rec.lastResult === "correct") perfectQuestions++;
    });

    var activeMistakeIds = Object.keys(userState.mistakes).filter(function (qid) {
      return Boolean(catalog.questionsById[qid] && userState.mistakes[qid]);
    });

    var bookmarkIds = Object.keys(userState.bookmarks).filter(function (qid) {
      return Boolean(catalog.questionsById[qid] && userState.bookmarks[qid]);
    });

    var personalAuditIds = Object.keys(userState.personalAudit).filter(function (qid) {
      var pa = userState.personalAudit[qid];
      return Boolean(catalog.questionsById[qid] && pa && (pa.status || (pa.note && pa.note.trim())));
    });

    var accuracyPct = practicedQuestions > 0
      ? Math.round((perfectQuestions / practicedQuestions) * 100)
      : 0;
    var earnedPct = totalMaxPoints > 0
      ? Math.round((totalEarnedPoints / totalMaxPoints) * 100)
      : 0;

    return {
      practicedQuestions: practicedQuestions,
      practicedPromptUnits: practicedPromptUnits,
      perfectQuestions: perfectQuestions,
      accuracyPct: accuracyPct,
      earnedPct: earnedPct,
      activeMistakeIds: activeMistakeIds,
      activeMistakeCount: activeMistakeIds.length,
      bookmarkIds: bookmarkIds,
      bookmarkCount: bookmarkIds.length,
      personalAuditIds: personalAuditIds,
      personalAuditCount: personalAuditIds.length
    };
  }

  function computeTopicProgress(topic) {
    var total = topic.questions.length;
    var practiced = 0;
    var perfect = 0;
    var earned = 0;
    var maxPossible = 0;

    topic.questions.forEach(function (q) {
      var rec = userState.records[q.id];
      if (!rec || !rec.attempts) return;
      practiced++;
      var qMax = q.format === "true_false" ? 1.0 : 0.25;
      maxPossible += qMax;
      earned += typeof rec.lastPoints === "number" ? rec.lastPoints : 0;
      if (rec.lastResult === "correct") perfect++;
    });

    return {
      total: total,
      practiced: practiced,
      perfect: perfect,
      completionPct: total > 0 ? Math.round((practiced / total) * 100) : 0,
      accuracyPct: maxPossible > 0 ? Math.round((earned / maxPossible) * 100) : null
    };
  }

  function recordQuestionAttempt(question, pointsEarned, maxPoints, isFullCorrect) {
    if (!question) return;
    var prev = userState.records[question.id] || {
      attempts: 0,
      correct: 0,
      wrong: 0,
      lastResult: "unanswered",
      lastPoints: 0,
      maxPoints: maxPoints
    };

    prev.attempts += 1;
    if (isFullCorrect) {
      prev.correct += 1;
      prev.lastResult = "correct";
      // Graduate from active mistake bank if previously missed
      if (userState.mistakes[question.id]) {
        delete userState.mistakes[question.id];
      }
    } else {
      prev.wrong += 1;
      prev.lastResult = pointsEarned > 0 ? "partial" : "wrong";
      var prevMistake = userState.mistakes[question.id] || { wrongCount: 0, lastWrongAt: 0 };
      prevMistake.wrongCount += 1;
      prevMistake.lastWrongAt = Date.now();
      userState.mistakes[question.id] = prevMistake;
    }

    prev.lastPoints = pointsEarned;
    prev.maxPoints = maxPoints;
    prev.updatedAt = Date.now();
    userState.records[question.id] = prev;
    savePersistedState(userState);
  }

  /* ------------------------------------------------------------------------
     6. Practice Queue Builder & Exam Stratified Generator
     ------------------------------------------------------------------------ */

  function groupQuestionsKeepingPassages(qList, shouldShuffle) {
    if (!shouldShuffle) {
      return qList.map(function (q) { return q.id; });
    }
    // Group contiguous or same-passage questions into atomic blocks so a passage's blanks stay together!
    var blocks = [];
    var passageBlocks = {};

    qList.forEach(function (q) {
      if (q.scopedPassageKey) {
        if (!passageBlocks[q.scopedPassageKey]) {
          passageBlocks[q.scopedPassageKey] = [];
          blocks.push(passageBlocks[q.scopedPassageKey]);
        }
        passageBlocks[q.scopedPassageKey].push(q.id);
      } else {
        blocks.push([q.id]);
      }
    });

    var shuffledBlocks = shuffleArray(blocks);
    var flat = [];
    shuffledBlocks.forEach(function (b) {
      b.forEach(function (id) { flat.push(id); });
    });
    return flat;
  }

  function rebuildPracticeQueue(resetAnswers) {
    var f = ui.practice.filters;
    var candidates;

    if (Array.isArray(ui.practice.customQueueIds) && ui.practice.customQueueIds.length > 0) {
      candidates = ui.practice.customQueueIds
        .map(function (id) { return catalog.questionsById[id]; })
        .filter(Boolean);
    } else {
      candidates = catalog.questions.filter(function (q) {
        if (f.subjectId !== "all" && q.subjectId !== f.subjectId) return false;
        if (f.partId !== "all" && q.partId !== f.partId) return false;
        if (f.topicId !== "all" && q.topicId !== f.topicId) return false;

        if (f.format === "mcq" && q.format !== "mcq") return false;
        if (f.format === "true_false" && q.format !== "true_false") return false;
        if (f.format === "passage" && !catalog.getPassageForQuestion(q)) return false;
        if (f.format === "audit_flagged" && q.audit.status === "verified") return false;

        var rec = userState.records[q.id];
        var pa = userState.personalAudit[q.id];
        if (f.status === "unanswered" && rec && rec.attempts > 0) return false;
        if (f.status === "mistakes" && !userState.mistakes[q.id]) return false;
        if (f.status === "bookmarked" && !userState.bookmarks[q.id]) return false;
        if (f.status === "personal_questioned" && (!pa || pa.status !== "questioned")) return false;

        return true;
      });
    }

    var orderedIds = groupQuestionsKeepingPassages(candidates, f.shuffleQuestions);
    if (f.limit > 0 && orderedIds.length > f.limit && !ui.practice.customQueueIds) {
      orderedIds = orderedIds.slice(0, f.limit);
    }

    ui.practice.queue = orderedIds;
    if (ui.practice.currentIndex >= orderedIds.length) {
      ui.practice.currentIndex = 0;
    }

    if (resetAnswers) {
      ui.practice.currentIndex = 0;
      ui.practice.mcqAnswers = {};
      ui.practice.tfDrafts = {};
      ui.practice.graded = {};
      ui.practice.optionPerms = {};
    }

    orderedIds.forEach(function (qid) {
      var q = catalog.questionsById[qid];
      if (q && q.format === "mcq" && !ui.practice.optionPerms[qid]) {
        var built = buildShuffledMcq(q, f.shuffleOptions ? Math.random : false);
        ui.practice.optionPerms[qid] = built.perm;
      }
    });
  }

  /**
   * Stratified random sample across topics so every lesson is represented evenly.
   */
  function drawStratifiedQuestions(pool, targetCount) {
    if (pool.length <= targetCount) return shuffleArray(pool);
    var byTopic = {};
    var topicIds = [];
    pool.forEach(function (q) {
      if (!byTopic[q.topicId]) {
        byTopic[q.topicId] = [];
        topicIds.push(q.topicId);
      }
      byTopic[q.topicId].push(q);
    });

    topicIds = shuffleArray(topicIds);
    topicIds.forEach(function (tid) {
      byTopic[tid] = shuffleArray(byTopic[tid]);
    });

    var picked = [];
    var round = 0;
    while (picked.length < targetCount) {
      var addedInRound = false;
      for (var i = 0; i < topicIds.length && picked.length < targetCount; i++) {
        var bucket = byTopic[topicIds[i]];
        if (round < bucket.length) {
          picked.push(bucket[round]);
          addedInRound = true;
        }
      }
      if (!addedInRound) break;
      round++;
    }
    return picked;
  }

  /**
   * Builds authentic 2025 Ministry of Education exam papers:
   * - anh12-thpt2025: 40 MCQs (50 min) keeping Cloze, Text Completion, and Reading passage groups intact!
   * - su12-thpt2025: 24 MCQs + 4 Đúng/Sai (50 min) = 6.0đ + 4.0đ = 10.0đ
   * - su12-dc-thpt2025: 24 MCQs + 4 Đúng/Sai from Đề cương CK1 (50 min) = 10.0đ
   * - su12-40: 32 MCQs + 8 Đúng/Sai (60 min) -> scaled to /10.0đ
   * - ktpl12-thpt2025: 24 MCQs + 4 Đúng/Sai (50 min) = 6.0đ + 4.0đ = 10.0đ
   */
  function generateExamPaper(presetId, customCfg) {
    if (presetId === "anh12-thpt2025") {
      var anhPool = catalog.questions.filter(function (q) {
        return q.subjectId === "anh12" && q.format === "mcq";
      });

      // Group passage questions by scopedPassageKey
      var passageGroups = {};
      var standaloneGrammar = [];
      var arrangements = [];

      anhPool.forEach(function (q) {
        if (q.scopedPassageKey && catalog.getPassageForQuestion(q)) {
          if (!passageGroups[q.scopedPassageKey]) {
            passageGroups[q.scopedPassageKey] = [];
          }
          passageGroups[q.scopedPassageKey].push(q);
        } else if (q.topicId.indexOf("p3") !== -1 || /\n\s*[a-e][\.\)]\s+/i.test(q.stem)) {
          arrangements.push(q);
        } else {
          standaloneGrammar.push(q);
        }
      });

      var clozeGroups = [];
      var completionGroups = [];
      var readingGroups = [];

      Object.keys(passageGroups).forEach(function (key) {
        var grp = passageGroups[key];
        if (grp[0].topicId.indexOf("p2") !== -1 || grp.length === 6) {
          clozeGroups.push(grp);
        } else if (grp.length <= 5) {
          completionGroups.push(grp);
        } else {
          readingGroups.push(grp);
        }
      });

      clozeGroups = shuffleArray(clozeGroups);
      completionGroups = shuffleArray(completionGroups);
      readingGroups = shuffleArray(readingGroups);
      arrangements = shuffleArray(arrangements);
      standaloneGrammar = shuffleArray(standaloneGrammar);

      var selected = [];
      var selectedSet = {};
      function addGroup(list) {
        list.forEach(function (q) {
          if (!selectedSet[q.id] && selected.length < 40) {
            selectedSet[q.id] = true;
            selected.push(q);
          }
        });
      }

      // 2 Cloze passages (12) + 5 Arrangements (5) + 1 Text Completion (5) + 1 Reading (8) + 10 Grammar = 40
      clozeGroups.slice(0, 2).forEach(addGroup);
      addGroup(arrangements.slice(0, 5));
      completionGroups.slice(0, 1).forEach(addGroup);
      readingGroups.slice(0, 1).forEach(addGroup);

      var remainingNeeded = 40 - selected.length;
      if (remainingNeeded > 0) {
        addGroup(standaloneGrammar.slice(0, remainingNeeded));
      }
      if (selected.length < 40) {
        var leftover = shuffleArray(anhPool.filter(function (q) { return !selectedSet[q.id]; }));
        addGroup(leftover.slice(0, 40 - selected.length));
      }

      return {
        presetId: presetId,
        title: "Đề chuẩn Tiếng Anh 12 THPT 2025 (40 câu · 50 phút)",
        subjectId: "anh12",
        durationMinutes: 50,
        mcqQuestions: selected,
        tfQuestions: []
      };
    }

    if (presetId === "su12-thpt2025" || presetId === "su12-dc-thpt2025") {
      var onlyDc = presetId === "su12-dc-thpt2025";
      var suMcqs = catalog.questions.filter(function (q) {
        return q.subjectId === "su12" && q.format === "mcq" && (!onlyDc || q.partId === "su12-dc");
      });
      var suTfs = catalog.questions.filter(function (q) {
        return q.subjectId === "su12" && q.format === "true_false" && (!onlyDc || q.partId === "su12-dc");
      });
      if (onlyDc && suMcqs.length === 0) {
        suMcqs = catalog.questions.filter(function (q) { return q.subjectId === "su12" && q.format === "mcq"; });
        suTfs = catalog.questions.filter(function (q) { return q.subjectId === "su12" && q.format === "true_false"; });
      }
      return {
        presetId: presetId,
        title: onlyDc
          ? "Đề chuẩn Lịch sử 12 — Trọng tâm Đề cương CK1 (28 câu · 50 phút)"
          : "Đề chuẩn Lịch sử 12 THPT 2025 (28 câu · 50 phút)",
        subjectId: "su12",
        durationMinutes: 50,
        mcqQuestions: drawStratifiedQuestions(suMcqs, 24),
        tfQuestions: drawStratifiedQuestions(suTfs, 4)
      };
    }

    if (presetId === "su12-40") {
      var suAllMcqs = catalog.questions.filter(function (q) { return q.subjectId === "su12" && q.format === "mcq"; });
      var suAllTfs = catalog.questions.filter(function (q) { return q.subjectId === "su12" && q.format === "true_false"; });
      return {
        presetId: presetId,
        title: "Đề luyện tổng hợp Lịch sử 12 Mở rộng (40 câu · 60 phút)",
        subjectId: "su12",
        durationMinutes: 60,
        mcqQuestions: drawStratifiedQuestions(suAllMcqs, 32),
        tfQuestions: drawStratifiedQuestions(suAllTfs, 8)
      };
    }

    if (presetId === "ktpl12-thpt2025") {
      var ktMcqs = catalog.questions.filter(function (q) { return q.subjectId === "ktpl12" && q.format === "mcq"; });
      var ktTfs = catalog.questions.filter(function (q) { return q.subjectId === "ktpl12" && q.format === "true_false"; });
      return {
        presetId: presetId,
        title: "Đề chuẩn GDKT & Pháp luật 12 THPT 2025 (28 câu · 50 phút)",
        subjectId: "ktpl12",
        durationMinutes: 50,
        mcqQuestions: drawStratifiedQuestions(ktMcqs, 24),
        tfQuestions: drawStratifiedQuestions(ktTfs, 4)
      };
    }

    // Custom exam builder
    var cfg = customCfg || ui.exam.customConfig;
    var subjId = cfg.subjectId || "su12";
    var poolMcq = catalog.questions.filter(function (q) {
      return (subjId === "all" || q.subjectId === subjId) && q.format === "mcq";
    });
    var poolTf = catalog.questions.filter(function (q) {
      return (subjId === "all" || q.subjectId === subjId) && q.format === "true_false";
    });
    var mcqTarget = Math.max(0, Math.min(poolMcq.length, Number(cfg.mcqCount) || 24));
    var tfTarget = Math.max(0, Math.min(poolTf.length, Number(cfg.tfCount) || 0));
    var mins = Math.max(5, Math.min(180, Number(cfg.minutes) || 50));

    return {
      presetId: "custom",
      title: "Đề thi tùy chỉnh (" + (mcqTarget + tfTarget) + " câu · " + mins + " phút)",
      subjectId: subjId,
      durationMinutes: mins,
      mcqQuestions: subjId === "anh12"
        ? groupQuestionsKeepingPassages(poolMcq, true).slice(0, mcqTarget).map(function (id) { return catalog.questionsById[id]; })
        : drawStratifiedQuestions(poolMcq, mcqTarget),
      tfQuestions: drawStratifiedQuestions(poolTf, tfTarget)
    };
  }

  /* ------------------------------------------------------------------------
     7. View Renderers (HTML Builders — 100% XSS-Escaped)
     ------------------------------------------------------------------------ */

  function renderAuditStatusBadge(auditStatus) {
    if (auditStatus === "corrected_key") {
      return '<span class="badge badge-corrected" title="Đáp án gạch chân trong file gốc bị sai — đã kiểm chứng &amp; đính chính chuẩn SGK">⚠ Đính chính đáp án gốc</span>';
    }
    if (auditStatus === "flawed_question") {
      return '<span class="badge badge-flawed" title="Đề gốc có lỗi chế bản / lỗi dùng từ — có hướng dẫn xử lý khi đi thi">⚑ Lưu ý lỗi đề gốc</span>';
    }
    return '<span class="badge badge-verified">✓ Đã kiểm chứng</span>';
  }

  function renderPassageCardHtml(question, siblings, activeQid, actionJumpAttr) {
    var passage = catalog.getPassageForQuestion(question);
    if (!passage) return "";
    var activeBlankNum = question.questionNumber;
    var bodyHtml = formatRichText(passage.body, {
      isPassage: true,
      activeBlankNum: activeBlankNum,
      preserveParagraphs: true
    });

    var siblingsHtml = "";
    if (siblings && siblings.length > 1) {
      siblingsHtml =
        '<div class="passage-siblings">' +
          "<span>Các câu thuộc bài đọc này:</span>" +
          siblings
            .map(function (sq) {
              var isCur = sq.id === activeQid;
              return (
                '<button type="button" class="chip ' +
                (isCur ? "is-active" : "") +
                '" data-action="' +
                escapeHtml(actionJumpAttr || "jump-passage-sibling") +
                '" data-qid="' +
                escapeHtml(sq.id) +
                '">' +
                escapeHtml(sq.numberLabel) +
                "</button>"
              );
            })
            .join("") +
        "</div>";
    }

    return (
      '<aside class="passage-card" aria-label="Bài đọc đi kèm câu hỏi">' +
        '<div class="passage-header">' +
          "<div>" +
            '<span class="badge badge-anh12">📖 Bài đọc / Ngữ liệu đi kèm</span>' +
            '<h3 class="passage-title">' + escapeHtml(passage.title) + "</h3>" +
          "</div>" +
        "</div>" +
        (passage.instruction
          ? '<div class="passage-instruction">' + formatRichText(passage.instruction) + "</div>"
          : "") +
        '<div class="passage-body">' + bodyHtml + "</div>" +
        siblingsHtml +
      "</aside>"
    );
  }

  /* ---- View 1: Dashboard (Tổng quan) ---- */
  function renderDashboardView() {
    var st = catalog.stats;
    var ua = computeUserAnalytics();

    var heroHtml =
      '<section class="hero-banner">' +
        '<div class="hero-content">' +
          '<div class="hero-eyebrow">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><path d="m9 12 2 2 4-4"></path></svg>' +
            "<span>ÔN THI HỌC KÌ 1 LỚP 12 · CẤU TRÚC MỚI THPT 2025 &amp; TỰ KIỂM NGHIỆM ĐỀ</span>" +
          "</div>" +
          '<h1 class="hero-title">Hệ thống Luyện đề &amp; Tự Kiểm Nghiệm Đáp Án — Anh · Sử · GDKT&amp;PL 12</h1>' +
          '<p class="hero-desc">' +
            "Tích hợp đầy đủ <strong>" + st.totalQuestions + " câu hỏi</strong> (" + st.totalMcq + " câu Trắc nghiệm A–D &amp; " +
            st.totalTrueFalse + " câu Đúng/Sai = " + st.totalStatements + " mệnh đề), hỗ trợ bài đọc song song cho Tiếng Anh 12, " +
            "chấm điểm lũy tiến <strong>0,10 – 0,25 – 0,50 – 1,00đ</strong> chuẩn Bộ GD&amp;ĐT 2025 và trung tâm <strong>đính chính " +
            st.totalAuditFindings + " lỗi đáp án tham khảo / lỗi chế bản</strong> từ tài liệu gốc." +
          "</p>" +
        "</div>" +
        '<div class="hero-actions">' +
          '<button type="button" class="btn btn-lg hero-btn-light" data-action="nav-view" data-view="practice">Bắt đầu Luyện tập</button>' +
          '<button type="button" class="btn btn-lg hero-btn-outline" data-action="nav-view" data-view="exam">Phòng Thi thử 2025</button>' +
          '<button type="button" class="btn btn-lg hero-btn-outline" data-action="nav-view" data-view="audit">Tự Kiểm Nghiệm Đề (' + st.totalAuditFindings + ")</button>" +
        "</div>" +
      "</section>";

    var kpiHtml =
      '<section class="kpi-grid" aria-label="Chỉ số tổng quan">' +
        '<div class="kpi-card">' +
          '<div class="kpi-top">' +
            '<span class="kpi-label">Ngân hàng câu hỏi</span>' +
            '<span class="kpi-icon badge-anh12"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg></span>' +
          "</div>" +
          '<div class="kpi-value">' + st.totalQuestions + " câu</div>" +
          '<div class="kpi-sub">' + st.totalMcq + " MCQ · " + st.totalTrueFalse + " Đúng/Sai (" + st.totalStatements + " mệnh đề)</div>" +
        "</div>" +

        '<div class="kpi-card">' +
          '<div class="kpi-top">' +
            '<span class="kpi-label">Số ý &amp; mệnh đề đã luyện</span>' +
            '<span class="kpi-icon badge-ktpl12"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg></span>' +
          "</div>" +
          '<div class="kpi-value">' + ua.practicedPromptUnits + " / " + st.totalPromptUnits + "</div>" +
          '<div class="kpi-sub">Đã làm ' + ua.practicedQuestions + " / " + st.totalQuestions + " câu hỏi</div>" +
        "</div>" +

        '<div class="kpi-card">' +
          '<div class="kpi-top">' +
            '<span class="kpi-label">Độ chính xác tích lũy</span>' +
            '<span class="kpi-icon badge-verified"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20V10"></path><path d="M18 20V4"></path><path d="M6 20v-4"></path></svg></span>' +
          "</div>" +
          '<div class="kpi-value">' + (ua.practicedQuestions > 0 ? ua.earnedPct + "%" : "—") + "</div>" +
          '<div class="kpi-sub">' + ua.perfectQuestions + " câu đạt điểm tuyệt đối</div>" +
        "</div>" +

        '<div class="kpi-card">' +
          '<div class="kpi-top">' +
            '<span class="kpi-label">Ngân hàng câu sai &amp; ★</span>' +
            '<span class="kpi-icon badge-su12"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg></span>' +
          "</div>" +
          '<div class="kpi-value">' + ua.activeMistakeCount + " câu sai</div>" +
          '<div class="kpi-sub">' + ua.bookmarkCount + ' câu đánh dấu ★ · <a href="#mistakes" data-action="nav-view" data-view="mistakes">Ôn lại ngay</a></div>' +
        "</div>" +

        '<div class="kpi-card kpi-card-highlight">' +
          '<div class="kpi-top">' +
            '<span class="kpi-label">Tự kiểm nghiệm &amp; Đính chính</span>' +
            '<span class="kpi-icon badge-flawed"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><path d="M12 8v4"></path><path d="M12 16h.01"></path></svg></span>' +
          "</div>" +
          '<div class="kpi-value">' + st.totalAuditFindings + " phát hiện</div>" +
          '<div class="kpi-sub">' + st.correctedKeyCount + " đính chính key · " + st.flawedQuestionCount + " lỗi đề gốc</div>" +
        "</div>" +
      "</section>";

    var subjectCardsHtml = catalog.subjects
      .map(function (subj) {
        var practiced = 0;
        var earned = 0;
        var maxPts = 0;
        subj.questions.forEach(function (q) {
          var rec = userState.records[q.id];
          if (rec && rec.attempts > 0) {
            practiced++;
            earned += typeof rec.lastPoints === "number" ? rec.lastPoints : 0;
            maxPts += q.format === "true_false" ? 1.0 : 0.25;
          }
        });
        var pct = subj.questions.length > 0 ? Math.round((practiced / subj.questions.length) * 100) : 0;
        var accText = maxPts > 0 ? " · Chính xác " + Math.round((earned / maxPts) * 100) + "%" : "";
        var auditTotal = subj.correctedKeyCount + subj.flawedQuestionCount;

        var topicsRows = subj.topics
          .map(function (t) {
            var tp = computeTopicProgress(t);
            return (
              '<button type="button" class="subject-topic-row" data-action="practice-topic" data-subject="' +
              escapeHtml(subj.id) +
              '" data-topic="' +
              escapeHtml(t.id) +
              '" title="Luyện chuyên đề: ' +
              escapeHtml(t.title) +
              '">' +
                '<span class="subject-topic-name">' + escapeHtml(t.title) + "</span>" +
                '<span class="subject-topic-count">' +
                  tp.practiced + "/" + tp.total + " câu" +
                  (t.tfCount > 0 ? " (" + t.tfCount + " Đ/S)" : "") +
                "</span>" +
              "</button>"
            );
          })
          .join("");

        return (
          '<article class="subject-card" style="--subject-accent: ' + escapeHtml(subj.color) + '">' +
            "<div>" +
              '<div class="subject-card-head">' +
                "<div>" +
                  '<span class="badge ' + escapeHtml(subj.badgeClass) + '">' + escapeHtml(subj.parts.length + " bộ nguồn tài liệu") + "</span>" +
                  '<h3 class="subject-card-title">' + escapeHtml(subj.name) + "</h3>" +
                  '<div class="subject-card-meta">' +
                    subj.questions.length + " câu (" + subj.mcqCount + " MCQ" +
                    (subj.tfCount > 0 ? " · " + subj.tfCount + " Đúng/Sai" : "") +
                    (subj.passageCount > 0 ? " · " + subj.passageCount + " bài đọc" : "") + ")" +
                  "</div>" +
                "</div>" +
                (auditTotal > 0
                  ? '<button type="button" class="badge badge-flawed" data-action="audit-subject" data-subject="' +
                    escapeHtml(subj.id) +
                    '" title="Xem các câu đính chính &amp; lỗi đề gốc của môn này">⚑ ' +
                    auditTotal +
                    " kiểm nghiệm</button>"
                  : '<span class="badge badge-verified">✓ Chuẩn</span>') +
              "</div>" +

              '<div class="progress-bar-wrap" style="margin: 14px 0;">' +
                '<div class="progress-bar-labels">' +
                  "<span>Tiến độ: " + practiced + "/" + subj.questions.length + " câu" + accText + "</span>" +
                  "<span>" + pct + "%</span>" +
                "</div>" +
                '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
              "</div>" +

              '<div class="subject-topic-list">' + topicsRows + "</div>" +
            "</div>" +

            '<div class="subject-card-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="practice-subject" data-subject="' + escapeHtml(subj.id) + '">Luyện theo chuyên đề</button>' +
              '<button type="button" class="btn btn-sm" data-action="start-exam-preset" data-preset="' + escapeHtml(subj.defaultExamPreset) + '">Thi thử chuẩn THPT 2025</button>' +
              '<button type="button" class="btn btn-warning btn-sm" data-action="audit-subject" data-subject="' + escapeHtml(subj.id) + '">Xem Kiểm nghiệm đề</button>' +
            "</div>" +
          "</article>"
        );
      })
      .join("");

    // Compute weakest or high-priority topics recommendation
    var topicRankings = catalog.topics.map(function (t) {
      var prog = computeTopicProgress(t);
      return { topic: t, prog: prog };
    });
    var practicedWithMistakes = topicRankings
      .filter(function (item) { return item.prog.practiced > 0 && item.prog.accuracyPct !== null && item.prog.accuracyPct < 100; })
      .sort(function (a, b) { return a.prog.accuracyPct - b.prog.accuracyPct; });

    var recommendedList = practicedWithMistakes.length > 0
      ? practicedWithMistakes.slice(0, 4)
      : topicRankings
          .slice()
          .sort(function (a, b) { return b.topic.auditCount - a.topic.auditCount || b.topic.questions.length - a.topic.questions.length; })
          .slice(0, 4);

    var weakTopicsHtml = recommendedList
      .map(function (item) {
        var t = item.topic;
        var p = item.prog;
        var subtitle = p.practiced > 0
          ? "Đã luyện " + p.practiced + "/" + p.total + " câu · Độ chính xác: " + p.accuracyPct + "%"
          : t.total || (t.questions.length + " câu (" + t.mcqCount + " MCQ" + (t.tfCount ? ", " + t.tfCount + " Đúng/Sai" : "") + ")" + (t.auditCount ? " · " + t.auditCount + " lưu ý kiểm nghiệm" : ""));
        return (
          '<div class="weak-topic-item">' +
            "<div>" +
              '<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">' +
                '<span class="badge ' + escapeHtml(t.badgeClass) + '">' + escapeHtml(t.subjectName) + "</span>" +
                '<strong style="font-size:13.5px;">' + escapeHtml(t.title) + "</strong>" +
              "</div>" +
              '<div style="font-size:12px;color:var(--text-muted);">' + escapeHtml(subtitle) + "</div>" +
            "</div>" +
            '<button type="button" class="btn btn-sm btn-primary" data-action="practice-topic" data-subject="' +
              escapeHtml(t.subjectId) + '" data-topic="' + escapeHtml(t.id) + '">Ôn ngay</button>' +
          "</div>"
        );
      })
      .join("");

    var bottomHtml =
      '<section class="dashboard-bottom-grid">' +
        '<div class="panel-card">' +
          "<h3>🎯 Đề xuất chuyên đề trọng tâm &amp; cần củng cố</h3>" +
          '<p class="panel-desc">' +
            (practicedWithMistakes.length > 0
              ? "Xếp hạng tự động các chuyên đề có tỉ lệ mất điểm cao nhất để bạn ưu tiên khắc phục trước kì thi."
              : "Gợi ý các chuyên đề giàu câu hỏi vận dụng &amp; có nhiều phát hiện đính chính đáp án nhất để khởi động.") +
          "</p>" +
          '<div class="weak-topic-list">' +
            (weakTopicsHtml || '<div class="empty-card">Chưa có dữ liệu chuyên đề.</div>') +
          "</div>" +
        "</div>" +

        '<div class="panel-card">' +
          "<h3>💾 Sao lưu, Khôi phục &amp; Quản lý Tiến độ</h3>" +
          '<p class="panel-desc">Toàn bộ lịch sử làm bài, ngân hàng câu sai, dấu ★ và ghi chú tự kiểm nghiệm được lưu cục bộ trên trình duyệt của bạn (100% Offline).</p>' +
          '<div style="display:flex;flex-direction:column;gap:10px;">' +
            '<button type="button" class="btn" data-action="export-progress">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>' +
              "<span>Tải xuống bản sao lưu tiến độ (.json)</span>" +
            "</button>" +
            '<button type="button" class="btn" data-action="trigger-import-progress">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>' +
              "<span>Khôi phục tiến độ từ file JSON</span>" +
            "</button>" +
            '<button type="button" class="btn btn-danger" data-action="confirm-reset-progress">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>' +
              "<span>Đặt lại toàn bộ tiến độ học tập</span>" +
            "</button>" +
          "</div>" +
          (userState.examHistory.length > 0
            ? '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-light);font-size:12.5px;color:var(--text-muted);">' +
              "Đề thi thử gần nhất: <strong>" + escapeHtml(userState.examHistory[0].title) + "</strong> — <strong>" +
              formatScoreVN(userState.examHistory[0].score10) + "/10đ</strong>" +
              "</div>"
            : "") +
        "</div>" +
      "</section>";

    return (
      heroHtml +
      kpiHtml +
      '<div class="section-head">' +
        '<h2 class="section-title">Không gian Ôn tập theo Môn học</h2>' +
        '<p class="section-subtitle">Chọn trực tiếp từng chuyên đề hoặc vào Thi thử chuẩn cấu trúc Bộ GD&amp;ĐT 2025</p>' +
      "</div>" +
      '<section class="subject-grid">' + subjectCardsHtml + "</section>" +
      bottomHtml
    );
  }

  /* ---- Shared Personal Verification Note Controls ---- */
  function renderPersonalAuditControls(question, isOpen) {
    var pa = userState.personalAudit[question.id] || { status: "", note: "" };
    var isVerifiedByMe = pa.status === "verified_by_me";
    var isQuestioned = pa.status === "questioned";

    return (
      '<div class="personal-audit-bar">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;">' +
          '<span style="font-size:12px;font-weight:700;color:var(--text-muted);">Cá nhân tự kiểm nghiệm:</span>' +
          '<button type="button" class="btn btn-sm ' + (isVerifiedByMe ? "btn-success" : "") + '" data-action="set-personal-audit" data-qid="' + escapeHtml(question.id) + '" data-status="verified_by_me">' +
            "✓ Đã tự kiểm chứng" +
          "</button>" +
          '<button type="button" class="btn btn-sm ' + (isQuestioned ? "btn-danger" : "") + '" data-action="set-personal-audit" data-qid="' + escapeHtml(question.id) + '" data-status="questioned">' +
            "⚑ Cần xem lại / Nghi vấn" +
          "</button>" +
          '<button type="button" class="btn btn-sm" data-action="toggle-note-editor" data-qid="' + escapeHtml(question.id) + '">' +
            "✎ " + (pa.note ? "Sửa ghi chú (" + pa.note.length + " ký tự)" : "Thêm ghi chú cá nhân") +
          "</button>" +
        "</div>" +
      "</div>" +
      (pa.note && !isOpen
        ? '<div class="feedback-panel" style="margin-top:10px;border-left:3px solid var(--brand-primary);">' +
            '<div class="feedback-title">📝 Ghi chú kiểm nghiệm của bạn:</div>' +
            '<div style="font-size:13.5px;">' + formatRichText(pa.note) + "</div>" +
          "</div>"
        : "") +
      (isOpen
        ? '<div class="personal-note-editor">' +
            '<textarea id="personalNoteInput_' + escapeHtml(question.id) + '" placeholder="Ghi lại lập luận tự kiểm chứng của bạn, trích dẫn trang SGK hoặc câu hỏi muốn trao đổi với giáo viên...">' +
              escapeHtml(pa.note || "") +
            "</textarea>" +
            '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
              '<button type="button" class="btn btn-sm" data-action="toggle-note-editor" data-qid="' + escapeHtml(question.id) + '">Đóng</button>' +
              '<button type="button" class="btn btn-sm btn-primary" data-action="save-personal-note" data-qid="' + escapeHtml(question.id) + '">Lưu ghi chú</button>' +
            "</div>" +
          "</div>"
        : "")
    );
  }

  /* ---- Shared Question Explanation & Audit Proof Renderer ---- */
  function renderPostAnswerAuditAndExplanation(question, isOptionsShuffled, shuffledObj) {
    var html = "";

    // 1. Reference answer discrepancy callout for MCQ
    if (question.format === "mcq" && question.hasRefDiscrepancy) {
      var refOrigLetter = LETTERS[question.refAnswerIndex];
      var trueOrigLetter = LETTERS[question.answerIndex];
      html +=
        '<div class="discrepancy-alert">' +
          "<strong>⚠️ ĐÍNH CHÍNH ĐÁP ÁN THAM KHẢO TRONG FILE GỐC:</strong><br />" +
          "Tài liệu gốc gạch chân phương án <strong>" + refOrigLetter + " (" + escapeHtml(question.options[question.refAnswerIndex]) + ")</strong>, " +
          "nhưng kết quả kiểm chứng chuẩn SGK/tư liệu là phương án <strong>" + trueOrigLetter + " (" + escapeHtml(question.options[question.answerIndex]) + ")</strong>." +
          (isOptionsShuffled && shuffledObj
            ? "<br /><em>(Lưu ý: Do bạn bật Đảo đáp án, vị trí hiển thị hiện tại của đáp án chuẩn là <strong>" +
              LETTERS[shuffledObj.shuffledAnswerIndex] + "</strong>).</em>"
            : "") +
        "</div>";
    }

    // 2. Audit note (corrected_key or flawed_question)
    if (question.audit.status === "corrected_key" && question.audit.note) {
      html +=
        '<div class="discrepancy-alert">' +
          "<strong>🔍 Luận cứ Tự kiểm nghiệm &amp; Đính chính học thuật:</strong><br />" +
          formatRichText(question.audit.note) +
        "</div>";
    } else if (question.audit.status === "flawed_question") {
      html +=
        '<div class="flawed-alert">' +
          "<strong>⚑ Cảnh báo lỗi chế bản / lỗi đề gốc &amp; Hướng xử lý khi đi thi:</strong><br />" +
          formatRichText(question.audit.note || "Câu hỏi trong đề cương gốc có lỗi chế bản; đã chuẩn hóa phương án tối ưu nhất.") +
        "</div>";
    }

    // 3. Detailed academic explanation
    if (question.explanation) {
      html +=
        '<div class="feedback-panel">' +
          '<div class="feedback-title">💡 Giải thích chi tiết &amp; Căn cứ SGK:</div>' +
          '<div style="font-size:14px;line-height:1.6;">' + formatRichText(question.explanation) + "</div>" +
        "</div>";
    }

    return html;
  }

  /* ---- View 2: Practice Mode (Luyện tập Thông minh) ---- */
  function renderPracticeView() {
    if (ui.practice.queue.length === 0 && !ui.practice.customQueueIds) {
      rebuildPracticeQueue(false);
    }

    var f = ui.practice.filters;
    var availableParts = catalog.parts.filter(function (p) {
      return f.subjectId === "all" || p.subjectId === f.subjectId;
    });
    var availableTopics = catalog.topics.filter(function (t) {
      if (f.subjectId !== "all" && t.subjectId !== f.subjectId) return false;
      if (f.partId !== "all" && t.partId !== f.partId) return false;
      return true;
    });

    var filterPanelHtml =
      '<section class="filter-panel" aria-label="Bộ lọc luyện tập thông minh">' +
        '<div class="filter-grid">' +
          '<div class="field-group">' +
            '<label class="field-label" for="pracSubjectSelect">Môn học</label>' +
            '<select id="pracSubjectSelect" class="field-control" data-filter-change="practice-subject">' +
              '<option value="all"' + (f.subjectId === "all" ? " selected" : "") + ">Tất cả 3 môn (" + catalog.stats.totalQuestions + " câu)</option>" +
              catalog.subjects.map(function (s) {
                return '<option value="' + escapeHtml(s.id) + '"' + (f.subjectId === s.id ? " selected" : "") + ">" +
                  escapeHtml(s.name) + " (" + s.questions.length + " câu)</option>";
              }).join("") +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="pracPartSelect">Nguồn đề / Tập tài liệu</label>' +
            '<select id="pracPartSelect" class="field-control" data-filter-change="practice-part">' +
              '<option value="all"' + (f.partId === "all" ? " selected" : "") + ">Tất cả nguồn tài liệu</option>" +
              availableParts.map(function (p) {
                return '<option value="' + escapeHtml(p.partId) + '"' + (f.partId === p.partId ? " selected" : "") + ">" +
                  escapeHtml(p.sourceDoc) + "</option>";
              }).join("") +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="pracTopicSelect">Chuyên đề / Bài học</label>' +
            '<select id="pracTopicSelect" class="field-control" data-filter-change="practice-topic">' +
              '<option value="all"' + (f.topicId === "all" ? " selected" : "") + ">Tất cả chuyên đề (" + availableTopics.length + ")</option>" +
              availableTopics.map(function (t) {
                return '<option value="' + escapeHtml(t.id) + '"' + (f.topicId === t.id ? " selected" : "") + ">" +
                  escapeHtml(t.title) + " (" + t.questions.length + ")</option>";
              }).join("") +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="pracFormatSelect">Dạng câu hỏi THPT 2025</label>' +
            '<select id="pracFormatSelect" class="field-control" data-filter-change="practice-format">' +
              '<option value="all"' + (f.format === "all" ? " selected" : "") + ">Tất cả dạng câu</option>" +
              '<option value="mcq"' + (f.format === "mcq" ? " selected" : "") + ">Trắc nghiệm 4 lựa chọn (A/B/C/D)</option>" +
              '<option value="true_false"' + (f.format === "true_false" ? " selected" : "") + ">Đúng / Sai 4 mệnh đề (a, b, c, d)</option>" +
              '<option value="passage"' + (f.format === "passage" ? " selected" : "") + ">Đọc điền / Đọc hiểu có bài đọc</option>" +
              '<option value="audit_flagged"' + (f.format === "audit_flagged" ? " selected" : "") + ">Chỉ câu Đính chính / Lỗi đề gốc</option>" +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="pracStatusSelect">Trạng thái học tập</label>' +
            '<select id="pracStatusSelect" class="field-control" data-filter-change="practice-status">' +
              '<option value="all"' + (f.status === "all" ? " selected" : "") + ">Tất cả trạng thái</option>" +
              '<option value="unanswered"' + (f.status === "unanswered" ? " selected" : "") + ">Chưa làm</option>" +
              '<option value="mistakes"' + (f.status === "mistakes" ? " selected" : "") + ">Hay sai (Ngân hàng câu sai)</option>" +
              '<option value="bookmarked"' + (f.status === "bookmarked" ? " selected" : "") + ">Đã đánh dấu ★</option>" +
              '<option value="personal_questioned"' + (f.status === "personal_questioned" ? " selected" : "") + ">Đánh dấu nghi vấn ⚑</option>" +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="pracLimitSelect">Số lượng câu</label>' +
            '<select id="pracLimitSelect" class="field-control" data-filter-change="practice-limit">' +
              [0, 10, 20, 30, 40, 50].map(function (n) {
                return '<option value="' + n + '"' + (Number(f.limit) === n ? " selected" : "") + ">" +
                  (n === 0 ? "Tất cả câu khớp lọc" : n + " câu") + "</option>";
              }).join("") +
            "</select>" +
          "</div>" +
        "</div>" +

        '<div class="filter-toggles-row">' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:16px;">' +
            '<label class="checkbox-inline">' +
              '<input type="checkbox" data-toggle-change="practice-shuffle-q"' + (f.shuffleQuestions ? " checked" : "") + " />" +
              "<span>Đảo thứ tự câu hỏi (giữ nhóm bài đọc)</span>" +
            "</label>" +
            '<label class="checkbox-inline">' +
              '<input type="checkbox" data-toggle-change="practice-shuffle-opt"' + (f.shuffleOptions ? " checked" : "") + " />" +
              "<span>Đảo đáp án A / B / C / D</span>" +
            "</label>" +
            (ui.practice.customQueueIds
              ? '<span class="badge badge-anh12">Đang mở danh sách tùy chọn: ' +
                escapeHtml(ui.practice.customQueueLabel || ui.practice.queue.length + " câu") +
                '</span><button type="button" class="btn btn-sm" data-action="clear-custom-queue">Quay lại bộ lọc chuẩn</button>'
              : "") +
          "</div>" +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="btn btn-sm" data-action="restart-practice">Làm mới lượt luyện (' + ui.practice.queue.length + " câu)</button>" +
          "</div>" +
        "</div>" +
      "</section>";

    if (ui.practice.queue.length === 0) {
      return (
        filterPanelHtml +
        '<div class="empty-card">' +
          "<h3>Không có câu hỏi nào khớp với bộ lọc hiện tại</h3>" +
          "<p>Hãy thử đổi Môn học, Chuyên đề hoặc chuyển Trạng thái về &ldquo;Tất cả trạng thái&rdquo;.</p>" +
          '<button type="button" class="btn btn-primary" data-action="reset-practice-filters">Đặt lại bộ lọc mặc định</button>' +
        "</div>"
      );
    }

    var curIdx = Math.max(0, Math.min(ui.practice.queue.length - 1, ui.practice.currentIndex));
    ui.practice.currentIndex = curIdx;
    var qid = ui.practice.queue[curIdx];
    var q = catalog.questionsById[qid];

    // Navigator dots
    var navDotsHtml =
      '<div class="navigator-strip" aria-label="Danh sách câu trong phiên luyện tập">' +
        ui.practice.queue
          .map(function (itemQid, idx) {
            var itemQ = catalog.questionsById[itemQid];
            var isCur = idx === curIdx;
            var isGraded = Boolean(ui.practice.graded[itemQid]);
            var dotCls = "q-dot" + (isCur ? " is-current" : "");
            if (isGraded && itemQ) {
              if (itemQ.format === "mcq") {
                var chosenOrig = ui.practice.mcqAnswers[itemQid];
                dotCls += chosenOrig === itemQ.answerIndex ? " is-correct" : " is-wrong";
              } else {
                var tfRes = scoreTrueFalseQuestion(itemQ, ui.practice.tfDrafts[itemQid]);
                dotCls += tfRes.isPerfect ? " is-correct" : (tfRes.points > 0 ? " is-partial" : " is-wrong");
              }
            }
            if (userState.bookmarks[itemQid]) dotCls += " is-flagged";
            return (
              '<button type="button" class="' + dotCls + '" data-action="practice-jump-index" data-index="' + idx + '" title="' +
              escapeHtml(itemQ ? itemQ.numberLabel + " — " + itemQ.topicTitle : "Câu " + (idx + 1)) + '">' +
                (idx + 1) +
              "</button>"
            );
          })
          .join("") +
      "</div>";

    var passage = catalog.getPassageForQuestion(q);
    var siblings = catalog.getPassageSiblings(q);
    var passageHtml = passage ? renderPassageCardHtml(q, siblings, q.id, "practice-jump-qid") : "";

    var isGraded = Boolean(ui.practice.graded[q.id]);
    var isBookmarked = Boolean(userState.bookmarks[q.id]);
    var pa = userState.personalAudit[q.id] || {};
    var isDialogue = q.topicId.indexOf("p3") !== -1 || /\n\s*[a-e][\.\)]\s+/i.test(q.stem);

    var interactionHtml = "";
    var shuffledObj = null;

    if (q.format === "mcq") {
      var perm = ui.practice.optionPerms[q.id] || [0, 1, 2, 3];
      shuffledObj = buildShuffledMcq(q, perm);
      var chosenOrigIdx = ui.practice.mcqAnswers[q.id];

      interactionHtml =
        '<div class="mcq-options-list" role="group" aria-label="Các phương án lựa chọn">' +
          shuffledObj.displayOptions
            .map(function (opt) {
              var isChosen = chosenOrigIdx === opt.origIndex;
              var isTrueAns = opt.origIndex === q.answerIndex;
              var cls = "mcq-option-btn";
              if (isGraded) {
                if (isTrueAns) cls += " is-correct-option";
                else if (isChosen && !isTrueAns) cls += " is-wrong-choice";
              } else if (isChosen) {
                cls += " is-selected";
              }

              return (
                '<button type="button" class="' + cls + '" data-action="practice-pick-mcq" data-qid="' +
                escapeHtml(q.id) + '" data-orig-idx="' + opt.origIndex + '"' + (isGraded ? " disabled" : "") + ">" +
                  '<span class="mcq-letter">' + escapeHtml(opt.letter) + "</span>" +
                  '<span class="mcq-option-content">' +
                    formatRichText(opt.text) +
                    (isGraded && f.shuffleOptions
                      ? ' <span class="badge badge-neutral" style="margin-left:6px;">Gốc: ' + escapeHtml(opt.origLetter) + "</span>"
                      : "") +
                    (isGraded && q.refAnswerIndex === opt.origIndex && q.hasRefDiscrepancy
                      ? ' <span class="badge badge-corrected" style="margin-left:6px;">Đáp án gạch chân file gốc (SAI)</span>'
                      : "") +
                  "</span>" +
                "</button>"
              );
            })
            .join("") +
        "</div>" +
        (!isGraded
          ? '<div style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;">' +
              '<span style="font-size:12px;color:var(--text-muted);">Phím tắt: nhấn <strong>A–D</strong> hoặc <strong>1–4</strong> để chọn nhanh · <strong>←/→</strong> chuyển câu</span>' +
              '<button type="button" class="btn btn-sm" data-action="practice-reveal" data-qid="' + escapeHtml(q.id) + '">Xem đáp án ngay</button>' +
            "</div>"
          : '<div style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;">' +
              '<span class="badge ' + (chosenOrigIdx === q.answerIndex ? "badge-verified" : "badge-corrected") + '">' +
                (chosenOrigIdx === q.answerIndex
                  ? "✓ Chính xác (+0,25đ)"
                  : (typeof chosenOrigIdx === "number" ? "✗ Chưa đúng (0,00đ) — Đã lưu vào Ngân hàng câu sai" : "Đã mở đáp án tham khảo")) +
              "</span>" +
              '<button type="button" class="btn btn-sm" data-action="practice-retry-one" data-qid="' + escapeHtml(q.id) + '">Làm lại câu này</button>' +
            "</div>");
    } else {
      // 4-Statement True/False Interactive Widget
      var draft = ui.practice.tfDrafts[q.id] || {};
      var tfScore = scoreTrueFalseQuestion(q, draft);

      interactionHtml =
        '<div class="tf-widget">' +
          '<div class="tf-scoring-rule-hint">' +
            "<span><strong>Quy tắc chấm Bộ GD&amp;ĐT 2025:</strong> 1 ý đúng = <strong>0,10đ</strong> · 2 ý = <strong>0,25đ</strong> · 3 ý = <strong>0,50đ</strong> · 4 ý = <strong>1,00đ</strong></span>" +
            "<span>Đã chọn: <strong>" + tfScore.answeredCount + "/4</strong> mệnh đề</span>" +
          "</div>" +
          q.statements
            .map(function (stmt, sIdx) {
              var detail = tfScore.details[sIdx];
              var rowCls = "tf-row";
              if (isGraded) {
                rowCls += detail.isCorrect ? " is-row-correct" : " is-row-wrong";
              }
              var trueBtnCls = "tf-pill";
              var falseBtnCls = "tf-pill";
              if (!isGraded) {
                if (detail.chosen === true) trueBtnCls += " is-active-true";
                if (detail.chosen === false) falseBtnCls += " is-active-false";
              } else {
                if (detail.expected === true) trueBtnCls += " is-graded-correct";
                else if (detail.chosen === true) trueBtnCls += " is-graded-wrong";

                if (detail.expected === false) falseBtnCls += " is-graded-correct";
                else if (detail.chosen === false) falseBtnCls += " is-graded-wrong";
              }

              return (
                '<div class="' + rowCls + '">' +
                  '<div class="tf-row-main">' +
                    '<div class="tf-stmt-body">' +
                      '<span class="tf-stmt-label">' + escapeHtml(stmt.label) + ")</span>" +
                      '<div class="tf-stmt-text">' + formatRichText(stmt.text) + "</div>" +
                    "</div>" +
                    '<div class="tf-toggle-group" role="group" aria-label="Chọn Đúng hoặc Sai cho mệnh đề ' + escapeHtml(stmt.label) + '">' +
                      '<button type="button" class="' + trueBtnCls + '" data-action="practice-toggle-tf" data-qid="' +
                        escapeHtml(q.id) + '" data-label="' + escapeHtml(stmt.label) + '" data-val="true"' + (isGraded ? " disabled" : "") + ">Đúng</button>" +
                      '<button type="button" class="' + falseBtnCls + '" data-action="practice-toggle-tf" data-qid="' +
                        escapeHtml(q.id) + '" data-label="' + escapeHtml(stmt.label) + '" data-val="false"' + (isGraded ? " disabled" : "") + ">Sai</button>" +
                    "</div>" +
                  "</div>" +
                  (isGraded
                    ? '<div class="tf-stmt-feedback">' +
                        '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px;">' +
                          '<span class="badge ' + (detail.isCorrect ? "badge-verified" : "badge-corrected") + '">' +
                            (detail.isCorrect ? "✓ Bạn chọn đúng" : (detail.isAnswered ? "✗ Bạn chọn sai" : "— Chưa chọn")) +
                          "</span>" +
                          '<span class="badge badge-neutral">Đáp án chuẩn: ' + (detail.expected ? "ĐÚNG" : "SAI") + "</span>" +
                          (detail.hasRefDiscrepancy
                            ? '<span class="badge badge-corrected">⚠ File gốc gạch chân: ' + (detail.refAnswer ? "Đúng" : "Sai") + " (Đã đính chính!)</span>"
                            : "") +
                        "</div>" +
                        (stmt.explanation ? "<div>" + formatRichText(stmt.explanation) + "</div>" : "") +
                      "</div>"
                    : "") +
                "</div>"
              );
            })
            .join("") +
          (!isGraded
            ? '<div class="tf-grade-bar">' +
                '<span style="font-size:12px;color:var(--text-muted);">Phím tắt: nhấn <strong>1–4</strong> để đổi Đúng/Sai từng mệnh đề · <strong>Enter</strong> để chấm</span>' +
                '<div style="display:flex;gap:8px;">' +
                  '<button type="button" class="btn btn-sm" data-action="practice-reveal" data-qid="' + escapeHtml(q.id) + '">Xem đáp án</button>' +
                  '<button type="button" class="btn btn-primary" data-action="practice-grade-tf" data-qid="' + escapeHtml(q.id) + '">' +
                    "Chấm câu này (" + tfScore.answeredCount + "/4 mệnh đề)" +
                  "</button>" +
                "</div>" +
              "</div>"
            : '<div class="tf-score-banner">' +
                "<div>" +
                  "<strong>Kết quả chấm mệnh đề: Đúng " + tfScore.correctCount + "/4 ý</strong>" +
                  '<div style="font-size:12.5px;color:var(--text-secondary);">Thang điểm lũy tiến THPT 2025 (0,10 · 0,25 · 0,50 · 1,00đ)</div>' +
                "</div>" +
                '<div style="display:flex;align-items:center;gap:10px;">' +
                  '<span class="tf-score-points">+' + formatScoreVN(tfScore.points) + " / 1,00 điểm</span>" +
                  '<button type="button" class="btn btn-sm" data-action="practice-retry-one" data-qid="' + escapeHtml(q.id) + '">Làm lại câu này</button>' +
                "</div>" +
              "</div>") +
        "</div>";
    }

    var stemHtml = q.format === "true_false"
      ? '<div class="stem-case-box">' +
          '<div class="stem-case-label">📜 Tư liệu / Tình huống phân tích (Đọc kỹ và xét 4 mệnh đề a, b, c, d)</div>' +
          "<div>" + formatRichText(q.stem) + "</div>" +
        "</div>"
      : '<div class="question-stem' + (isDialogue ? " is-dialogue-stem" : "") + '">' + formatRichText(q.stem) + "</div>";

    var questionCardHtml =
      '<article class="question-card">' +
        '<div class="question-card-top">' +
          '<div class="question-badges">' +
            '<span class="badge ' + escapeHtml(q.badgeClass) + '">' + escapeHtml(q.subjectName) + "</span>" +
            '<span class="badge badge-neutral">Câu ' + (curIdx + 1) + "/" + ui.practice.queue.length + " · " + escapeHtml(q.numberLabel) + "</span>" +
            (q.format === "true_false"
              ? '<span class="badge badge-tf">Đúng/Sai 4 mệnh đề (1,0đ)</span>'
              : '<span class="badge badge-neutral">Trắc nghiệm A–D (0,25đ)</span>') +
            (q.cognitiveLevel ? '<span class="badge badge-neutral">' + escapeHtml(q.cognitiveLevel) + "</span>" : "") +
            (isGraded || q.audit.status === "flawed_question" ? renderAuditStatusBadge(q.audit.status) : "") +
          "</div>" +
          '<div class="question-actions-mini">' +
            '<button type="button" class="btn btn-sm star-btn ' + (isBookmarked ? "is-bookmarked" : "") + '" data-action="toggle-bookmark" data-qid="' + escapeHtml(q.id) + '" title="Lưu vào danh sách đánh dấu ★ (Phím B)">' +
              (isBookmarked ? "★ Đã lưu" : "☆ Lưu câu") +
            "</button>" +
            '<button type="button" class="btn btn-sm flag-btn ' + (pa.status === "questioned" ? "is-flagged" : "") + '" data-action="toggle-note-editor" data-qid="' + escapeHtml(q.id) + '" title="Ghi chú tự kiểm nghiệm">' +
              "⚑ Kiểm nghiệm" +
            "</button>" +
          "</div>" +
        "</div>" +

        '<div class="question-topic-crumb">' +
          escapeHtml(q.sourceDoc) + " &rsaquo; <strong>" + escapeHtml(q.topicTitle) + "</strong>" +
        "</div>" +

        stemHtml +
        interactionHtml +

        (isGraded ? renderPostAnswerAuditAndExplanation(q, f.shuffleOptions, shuffledObj) : "") +
        renderPersonalAuditControls(q, Boolean(ui.practice.openNoteEditor[q.id])) +

        '<div class="question-footer-nav">' +
          '<button type="button" class="btn" data-action="practice-prev"' + (curIdx === 0 ? " disabled" : "") + ">&larr; Câu trước</button>" +
          '<span style="font-size:12.5px;color:var(--text-muted);">ID: <code>' + escapeHtml(q.id) + "</code></span>" +
          '<button type="button" class="btn btn-primary" data-action="practice-next"' + (curIdx >= ui.practice.queue.length - 1 ? " disabled" : "") + ">Câu tiếp theo &rarr;</button>" +
        "</div>" +
      "</article>";

    return (
      filterPanelHtml +
      navDotsHtml +
      '<div class="question-workspace' + (passage ? " has-passage" : "") + '">' +
        passageHtml +
        questionCardHtml +
      "</div>"
    );
  }

  /* ---- View 3: Trung tâm "Tự Kiểm Nghiệm Câu Hỏi & Đính Chính Đề" ---- */
  function renderAuditCenterView() {
    var st = catalog.stats;
    var ua = computeUserAnalytics();
    var af = ui.audit;

    var availTopics = catalog.topics.filter(function (t) {
      return af.subjectId === "all" || t.subjectId === af.subjectId;
    });

    var normQ = normalizeSearchText(af.query);
    var filtered = catalog.questions.filter(function (q) {
      var pa = userState.personalAudit[q.id];
      var hasPersonal = Boolean(pa && (pa.status || (pa.note && pa.note.trim())));

      if (af.filterMode === "all_findings" && q.audit.status === "verified" && !q.hasRefDiscrepancy) return false;
      if (af.filterMode === "corrected_key" && q.audit.status !== "corrected_key" && !q.hasRefDiscrepancy) return false;
      if (af.filterMode === "flawed_question" && q.audit.status !== "flawed_question") return false;
      if (af.filterMode === "personal" && !hasPersonal) return false;

      if (af.subjectId !== "all" && q.subjectId !== af.subjectId) return false;
      if (af.topicId !== "all" && q.topicId !== af.topicId) return false;
      if (normQ && q.searchBlob.indexOf(normQ) === -1) return false;
      return true;
    });

    var visibleItems = filtered.slice(0, af.pageLimit);

    var heroHtml =
      '<section class="audit-hero">' +
        '<span class="hero-eyebrow">🛡️ TRUNG TÂM TỰ KIỂM NGHIỆM CÂU HỎI &amp; ĐÍNH CHÍNH ĐỀ CƯƠNG</span>' +
        "<h2>Đối chiếu Đáp án Gốc · Phát hiện Lỗi Chế bản · Học sinh Tự Kiểm Chứng</h2>" +
        "<p>" +
          "Mọi câu hỏi và đáp án gạch chân tham khảo trong tài liệu gốc (<em>&ldquo;Đáp án chỉ tham khảo, hãy kiểm chứng trước khi dùng&rdquo;</em>) " +
          "đã được giải độc lập và đối chiếu trực tiếp với SGK Chương trình GDPT 2018 &amp; văn bản tư liệu lịch sử gốc. " +
          "Bật <strong>Chế độ Tự giải mù</strong> để tự đặt giả thuyết của riêng bạn trước khi mở biên bản đính chính!" +
        "</p>" +
        '<div class="audit-stat-strip">' +
          '<div class="audit-stat-box">' +
            '<div class="audit-stat-num">' + st.totalQuestions + "</div>" +
            '<div class="audit-stat-lbl">Tổng câu hỏi đã rà soát 100%</div>' +
          "</div>" +
          '<div class="audit-stat-box">' +
            '<div class="audit-stat-num">' + st.correctedKeyCount + "</div>" +
            '<div class="audit-stat-lbl">Đính chính đáp án tham khảo SAI</div>' +
          "</div>" +
          '<div class="audit-stat-box">' +
            '<div class="audit-stat-num">' + st.flawedQuestionCount + "</div>" +
            '<div class="audit-stat-lbl">Cảnh báo lỗi chế bản / lỗi đề gốc</div>' +
          "</div>" +
          '<div class="audit-stat-box">' +
            '<div class="audit-stat-num">' + ua.personalAuditCount + "</div>" +
            '<div class="audit-stat-lbl">Câu bạn đã tự kiểm chứng / ghi chú</div>' +
          "</div>" +
        "</div>" +
      "</section>";

    var filterHtml =
      '<section class="filter-panel" aria-label="Bộ lọc Trung tâm Tự kiểm nghiệm">' +
        '<div class="filter-grid">' +
          '<div class="field-group">' +
            '<label class="field-label" for="auditModeSelect">Nhóm báo cáo kiểm nghiệm</label>' +
            '<select id="auditModeSelect" class="field-control" data-filter-change="audit-mode">' +
              '<option value="all_findings"' + (af.filterMode === "all_findings" ? " selected" : "") + ">Tất cả phát hiện Đính chính &amp; Lỗi đề (" + st.totalAuditFindings + ")</option>" +
              '<option value="corrected_key"' + (af.filterMode === "corrected_key" ? " selected" : "") + ">Đính chính đáp án gốc bị SAI (" + st.correctedKeyCount + ")</option>" +
              '<option value="flawed_question"' + (af.filterMode === "flawed_question" ? " selected" : "") + ">Cảnh báo lỗi chế bản / lỗi đề gốc (" + st.flawedQuestionCount + ")</option>" +
              '<option value="personal"' + (af.filterMode === "personal" ? " selected" : "") + ">Ghi chú &amp; Nghi vấn của tôi (" + ua.personalAuditCount + ")</option>" +
              '<option value="all_questions"' + (af.filterMode === "all_questions" ? " selected" : "") + ">Toàn bộ ngân hàng để Tự kiểm nghiệm (" + st.totalQuestions + ")</option>" +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="auditSubjectSelect">Môn học</label>' +
            '<select id="auditSubjectSelect" class="field-control" data-filter-change="audit-subject">' +
              '<option value="all"' + (af.subjectId === "all" ? " selected" : "") + ">Tất cả 3 môn</option>" +
              catalog.subjects.map(function (s) {
                var cnt = s.correctedKeyCount + s.flawedQuestionCount;
                return '<option value="' + escapeHtml(s.id) + '"' + (af.subjectId === s.id ? " selected" : "") + ">" +
                  escapeHtml(s.name) + " (" + cnt + " phát hiện)</option>";
              }).join("") +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="auditTopicSelect">Chuyên đề</label>' +
            '<select id="auditTopicSelect" class="field-control" data-filter-change="audit-topic">' +
              '<option value="all"' + (af.topicId === "all" ? " selected" : "") + ">Tất cả chuyên đề</option>" +
              availTopics.map(function (t) {
                return '<option value="' + escapeHtml(t.id) + '"' + (af.topicId === t.id ? " selected" : "") + ">" +
                  escapeHtml(t.title) + (t.auditCount ? " (" + t.auditCount + " lưu ý)" : "") + "</option>";
              }).join("") +
            "</select>" +
          "</div>" +

          '<div class="field-group">' +
            '<label class="field-label" for="auditQueryInput">Lọc từ khóa nhanh</label>' +
            '<input type="search" id="auditQueryInput" class="field-control" placeholder="VD: respiratory, Bài 8, thu nhập..." value="' + escapeHtml(af.query) + '" />' +
          "</div>" +
        "</div>" +

        '<div class="filter-toggles-row">' +
          '<label class="checkbox-inline">' +
            '<input type="checkbox" data-toggle-change="audit-blind-mode"' + (af.blindMode ? " checked" : "") + " />" +
            "<span>🙈 <strong>Chế độ Học sinh Tự Kiểm Nghiệm Mù</strong> (Ẩn đáp án chuẩn &amp; biên bản để tự giải trước khi đối chiếu)</span>" +
          "</label>" +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<span style="font-size:12.5px;color:var(--text-muted);">Đang hiển thị <strong>' + visibleItems.length + " / " + filtered.length + "</strong> câu</span>" +
            (filtered.length > 0
              ? '<button type="button" class="btn btn-sm btn-primary" data-action="practice-audit-filtered">Luyện toàn bộ ' + filtered.length + " câu này</button>"
              : "") +
          "</div>" +
        "</div>" +
      "</section>";

    var cardsHtml = visibleItems
      .map(function (q) {
        var isBlindHidden = af.blindMode && !af.blindRevealed[q.id];
        var cardMod = q.audit.status === "corrected_key"
          ? " is-corrected-card"
          : (q.audit.status === "flawed_question" ? " is-flawed-card" : "");
        var passage = catalog.getPassageForQuestion(q);

        var bodyComparisonHtml = "";
        if (isBlindHidden) {
          // Interactive blind hypothesis test widget inside Audit Center!
          if (q.format === "mcq") {
            var chosenBlind = af.blindMcqChoice[q.id];
            bodyComparisonHtml =
              '<div class="mcq-options-list" style="margin:12px 0;">' +
                q.options.map(function (optText, oIdx) {
                  var isSel = chosenBlind === oIdx;
                  return (
                    '<button type="button" class="mcq-option-btn' + (isSel ? " is-selected" : "") + '" data-action="audit-blind-pick-mcq" data-qid="' + escapeHtml(q.id) + '" data-orig-idx="' + oIdx + '">' +
                      '<span class="mcq-letter">' + LETTERS[oIdx] + "</span>" +
                      '<span class="mcq-option-content">' + formatRichText(optText) + "</span>" +
                    "</button>"
                  );
                }).join("") +
              "</div>" +
              '<button type="button" class="btn btn-primary btn-sm" data-action="audit-blind-reveal" data-qid="' + escapeHtml(q.id) + '">Đối chiếu kết quả kiểm nghiệm &rarr;</button>';
          } else {
            var bTf = af.blindTfChoice[q.id] || {};
            bodyComparisonHtml =
              '<div class="tf-widget" style="margin:12px 0;">' +
                q.statements.map(function (stmt) {
                  var curVal = bTf[stmt.label];
                  return (
                    '<div class="tf-row">' +
                      '<div class="tf-row-main">' +
                        '<div class="tf-stmt-body">' +
                          '<span class="tf-stmt-label">' + escapeHtml(stmt.label) + ")</span>" +
                          '<div class="tf-stmt-text">' + formatRichText(stmt.text) + "</div>" +
                        "</div>" +
                        '<div class="tf-toggle-group">' +
                          '<button type="button" class="tf-pill' + (curVal === true ? " is-active-true" : "") + '" data-action="audit-blind-toggle-tf" data-qid="' + escapeHtml(q.id) + '" data-label="' + escapeHtml(stmt.label) + '" data-val="true">Đúng</button>' +
                          '<button type="button" class="tf-pill' + (curVal === false ? " is-active-false" : "") + '" data-action="audit-blind-toggle-tf" data-qid="' + escapeHtml(q.id) + '" data-label="' + escapeHtml(stmt.label) + '" data-val="false">Sai</button>' +
                        "</div>" +
                      "</div>" +
                    "</div>"
                  );
                }).join("") +
                '<div><button type="button" class="btn btn-primary btn-sm" data-action="audit-blind-reveal" data-qid="' + escapeHtml(q.id) + '">Đối chiếu kết quả kiểm nghiệm &rarr;</button></div>' +
              "</div>";
          }
        } else {
          // Side-by-side comparison diff + full options/statements + proof!
          var refSummaryHtml = "";
          var verifiedSummaryHtml = "";
          var optionsOrStmtsHtml = "";

          if (q.format === "mcq") {
            var hasRef = typeof q.refAnswerIndex === "number";
            refSummaryHtml = hasRef
              ? "<strong>" + LETTERS[q.refAnswerIndex] + ". " + escapeHtml(q.options[q.refAnswerIndex]) + "</strong>" +
                (q.hasRefDiscrepancy ? ' <span class="badge badge-corrected">SAI</span>' : ' <span class="badge badge-verified">Khớp</span>')
              : "<em>Tài liệu gốc không gạch chân đáp án sẵn" +
                (q.audit.status === "flawed_question" ? " (Có lỗi chế bản câu hỏi/phương án)" : "") + "</em>";

            verifiedSummaryHtml =
              "<strong>" + LETTERS[q.answerIndex] + ". " + escapeHtml(q.options[q.answerIndex]) + "</strong>" +
              (af.blindMode && typeof af.blindMcqChoice[q.id] === "number"
                ? "<br /><span style='font-size:12px;'>Giả thuyết của bạn: <strong>" + LETTERS[af.blindMcqChoice[q.id]] + "</strong> (" +
                  (af.blindMcqChoice[q.id] === q.answerIndex ? "✓ Trùng khớp chuẩn!" : "✗ Khác đáp án chuẩn") + ")</span>"
                : "");

            optionsOrStmtsHtml =
              '<div class="mcq-options-list" style="margin:10px 0;">' +
                q.options.map(function (optText, oIdx) {
                  var isTrue = oIdx === q.answerIndex;
                  var isWrongRef = q.hasRefDiscrepancy && oIdx === q.refAnswerIndex;
                  var cls = "mcq-option-btn" + (isTrue ? " is-correct-option" : (isWrongRef ? " is-wrong-choice" : ""));
                  return (
                    '<div class="' + cls + '">' +
                      '<span class="mcq-letter">' + LETTERS[oIdx] + "</span>" +
                      '<span class="mcq-option-content">' +
                        formatRichText(optText) +
                        (isTrue ? ' <span class="badge badge-verified" style="margin-left:6px;">✓ Đáp án chuẩn sau kiểm nghiệm</span>' : "") +
                        (isWrongRef ? ' <span class="badge badge-corrected" style="margin-left:6px;">✗ Đáp án gạch chân file gốc (Sai)</span>' : "") +
                      "</span>" +
                    "</div>"
                  );
                }).join("") +
              "</div>";
          } else {
            var anyStmtRef = q.statements.some(function (s) { return s.refAnswer !== null; });
            refSummaryHtml = anyStmtRef
              ? q.statements.map(function (s) {
                  var mismatch = s.refAnswer !== null && s.refAnswer !== s.answer;
                  return "<span style='margin-right:10px;" + (mismatch ? "text-decoration:line-through;font-weight:800;" : "") + "'>" +
                    escapeHtml(s.label) + ") " + (s.refAnswer === null ? "—" : (s.refAnswer ? "Đúng" : "Sai")) +
                    (mismatch ? " (SAI)" : "") + "</span>";
                }).join("")
              : "<em>Tài liệu gốc không gạch chân sẵn đáp án Đúng/Sai</em>";

            verifiedSummaryHtml = q.statements.map(function (s) {
              return "<strong style='margin-right:10px;'>" + escapeHtml(s.label) + ") " + (s.answer ? "ĐÚNG" : "SAI") + "</strong>";
            }).join("");

            optionsOrStmtsHtml =
              '<div class="tf-widget" style="margin:10px 0;">' +
                q.statements.map(function (s) {
                  var mismatch = s.refAnswer !== null && s.refAnswer !== s.answer;
                  return (
                    '<div class="tf-row ' + (mismatch ? "is-row-wrong" : "") + '">' +
                      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">' +
                        '<div><strong>' + escapeHtml(s.label) + ")</strong> " + formatRichText(s.text) + "</div>" +
                        '<div style="display:flex;gap:6px;flex-shrink:0;">' +
                          (mismatch
                            ? '<span class="badge badge-corrected">Gốc: ' + (s.refAnswer ? "Đúng" : "Sai") + "</span>"
                            : "") +
                          '<span class="badge badge-verified">Chuẩn: ' + (s.answer ? "ĐÚNG" : "SAI") + "</span>" +
                        "</div>" +
                      "</div>" +
                      (s.explanation
                        ? '<div class="tf-stmt-feedback">' + formatRichText(s.explanation) + "</div>"
                        : "") +
                    "</div>"
                  );
                }).join("") +
              "</div>";
          }

          bodyComparisonHtml =
            optionsOrStmtsHtml +
            '<div class="audit-diff-grid">' +
              '<div class="audit-diff-box audit-diff-ref">' +
                '<div class="audit-diff-heading">📄 Đáp án tham khảo / Trạng thái file gốc</div>' +
                "<div>" + refSummaryHtml + "</div>" +
              "</div>" +
              '<div class="audit-diff-box audit-diff-verified">' +
                '<div class="audit-diff-heading">✅ Đáp án chuẩn sau kiểm nghiệm độc lập</div>' +
                "<div>" + verifiedSummaryHtml + "</div>" +
              "</div>" +
            "</div>" +
            (q.audit.note
              ? '<div class="audit-proof-box">' +
                  "<strong>🔍 Biên bản Tự Kiểm Nghiệm &amp; Đính Chính:</strong><br />" +
                  formatRichText(q.audit.note) +
                "</div>"
              : "") +
            (q.explanation
              ? '<div class="audit-proof-box">' +
                  "<strong>💡 Giải thích học thuật chi tiết:</strong><br />" +
                  formatRichText(q.explanation) +
                "</div>"
              : "");
        }

        return (
          '<article class="audit-card' + cardMod + '">' +
            '<div class="question-card-top">' +
              '<div class="question-badges">' +
                renderAuditStatusBadge(q.audit.status) +
                '<span class="badge ' + escapeHtml(q.badgeClass) + '">' + escapeHtml(q.subjectName) + "</span>" +
                '<span class="badge badge-neutral">' + escapeHtml(q.numberLabel) + "</span>" +
                '<span class="badge badge-neutral">' + (q.format === "true_false" ? "Đúng/Sai 4 mệnh đề" : "Trắc nghiệm A–D") + "</span>" +
              "</div>" +
              '<button type="button" class="btn btn-sm" data-action="open-single-in-practice" data-qid="' + escapeHtml(q.id) + '">Mở trong Luyện tập &rarr;</button>' +
            "</div>" +

            '<div class="question-topic-crumb">' + escapeHtml(q.sourceDoc) + " &rsaquo; <strong>" + escapeHtml(q.topicTitle) + "</strong></div>" +

            (passage
              ? '<details style="margin-bottom:12px;background:var(--bg-surface-alt);padding:10px 14px;border-radius:10px;border:1px solid var(--border-light);">' +
                  '<summary style="cursor:pointer;font-weight:700;font-size:13px;color:var(--brand-primary);">📖 Xem bài đọc đi kèm: ' + escapeHtml(passage.title) + "</summary>" +
                  '<div style="margin-top:10px;font-size:14px;line-height:1.65;">' +
                    formatRichText(passage.body, { isPassage: true, activeBlankNum: q.questionNumber, preserveParagraphs: true }) +
                  "</div>" +
                "</details>"
              : "") +

            '<div class="question-stem" style="margin-bottom:12px;">' + formatRichText(q.stem) + "</div>" +
            bodyComparisonHtml +
            renderPersonalAuditControls(q, Boolean(af.openNoteEditor[q.id])) +
          "</article>"
        );
      })
      .join("");

    var loadMoreHtml = filtered.length > visibleItems.length
      ? '<div style="text-align:center;margin-top:18px;">' +
          '<button type="button" class="btn btn-primary" data-action="audit-load-more">Xem thêm (' + (filtered.length - visibleItems.length) + " câu còn lại)</button>" +
        "</div>"
      : "";

    return (
      heroHtml +
      filterHtml +
      (visibleItems.length > 0
        ? '<div class="audit-cards-list">' + cardsHtml + "</div>" + loadMoreHtml
        : '<div class="empty-card">' +
            "<h3>Không tìm thấy câu hỏi nào trong nhóm kiểm nghiệm này</h3>" +
            "<p>Hãy đổi bộ lọc Nhóm báo cáo hoặc Môn học để xem các phát hiện khác.</p>" +
          "</div>")
    );
  }

  /* ---- View 4: Timed Mock Exam Simulator (Phòng Thi thử THPT 2025+) ---- */
  function renderExamView() {
    var ex = ui.exam;

    if (ex.status === "lobby") {
      var cfg = ex.customConfig;
      var historyHtml = userState.examHistory.length > 0
        ? '<div class="panel-card" style="margin-top:20px;">' +
            "<h3>📊 Lịch sử các lần Thi thử gần đây</h3>" +
            '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">' +
              userState.examHistory.slice(0, 8).map(function (h) {
                return (
                  '<div class="weak-topic-item">' +
                    "<div>" +
                      "<strong>" + escapeHtml(h.title) + "</strong>" +
                      '<div style="font-size:12px;color:var(--text-muted);">Thời gian làm: ' + formatDuration(h.durationSec) +
                      " · Đạt " + formatScoreVN(h.earnedPoints) + "/" + formatScoreVN(h.maxPoints) + " điểm gốc</div>" +
                    "</div>" +
                    '<span class="badge badge-verified" style="font-size:14px;padding:5px 12px;">' + formatScoreVN(h.score10) + " / 10đ</span>" +
                  "</div>"
                );
              }).join("") +
            "</div>" +
          "</div>"
        : "";

      return (
        '<div class="section-head">' +
          "<div>" +
            '<h2 class="section-title">⏱️ Phòng Thi thử Chuẩn Cấu trúc Mới THPT 2025+</h2>' +
            '<p class="section-subtitle">Mô phỏng chính xác cấu trúc đề, thời gian đếm ngược và thang điểm lũy tiến Bộ GD&amp;ĐT áp dụng từ năm 2025</p>' +
          "</div>" +
        "</div>" +

        '<section class="exam-presets-grid">' +
          '<article class="exam-preset-card">' +
            "<div>" +
              '<span class="badge badge-anh12">Tiếng Anh 12 · Chuẩn THPT 2025</span>' +
              "<h3>Đề chuẩn Tiếng Anh 12 (40 câu — 50 phút)</h3>" +
              '<ul class="exam-spec-list">' +
                "<li><strong>40 câu Trắc nghiệm A–D</strong> (0,25đ/câu = <strong>10,00 điểm</strong>)</li>" +
                "<li>Rút mẫu phân tầng giữ nguyên nhóm bài đọc: 2 bài Cloze Test, Sắp xếp hội thoại/thư/luận, 1 bài Text Completion &amp; 1 bài Reading Comprehension + Ngữ pháp HK1.</li>" +
              "</ul>" +
            "</div>" +
            '<button type="button" class="btn btn-primary" data-action="start-exam-preset" data-preset="anh12-thpt2025">Bắt đầu làm đề (50 phút)</button>' +
          "</article>" +

          '<article class="exam-preset-card">' +
            "<div>" +
              '<span class="badge badge-su12">Lịch sử 12 · Chuẩn THPT 2025</span>' +
              "<h3>Đề chuẩn Lịch sử 12 THPT 2025 (28 câu — 50 phút)</h3>" +
              '<ul class="exam-spec-list">' +
                "<li><strong>Phần I:</strong> 24 câu Trắc nghiệm A–D &times; 0,25đ = <strong>6,00 điểm</strong></li>" +
                "<li><strong>Phần II:</strong> 4 câu Đúng/Sai (16 mệnh đề) &times; tối đa 1,00đ (0,10 / 0,25 / 0,50 / 1,00đ) = <strong>4,00 điểm</strong></li>" +
                "<li>Rút mẫu phân tầng toàn bộ các bài Lịch sử 12 · Tổng <strong>10,00 điểm</strong>.</li>" +
              "</ul>" +
            "</div>" +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
              '<button type="button" class="btn btn-primary" data-action="start-exam-preset" data-preset="su12-thpt2025">Thi đề toàn diện (28 câu)</button>' +
              '<button type="button" class="btn" data-action="start-exam-preset" data-preset="su12-dc-thpt2025">Trọng tâm Đề cương CK1</button>' +
            "</div>" +
          "</article>" +

          '<article class="exam-preset-card">' +
            "<div>" +
              '<span class="badge badge-ktpl12">GDKT &amp; Pháp luật 12 · Chuẩn THPT 2025</span>' +
              "<h3>Đề chuẩn GDKT&amp;PL 12 Bài 7 (28 câu — 50 phút)</h3>" +
              '<ul class="exam-spec-list">' +
                "<li><strong>Phần I:</strong> 24 câu Trắc nghiệm A–D &times; 0,25đ = <strong>6,00 điểm</strong></li>" +
                "<li><strong>Phần II:</strong> 4 câu Tình huống Đúng/Sai &times; tối đa 1,00đ (lũy tiến 0,10 &rarr; 1,00đ) = <strong>4,00 điểm</strong></li>" +
                "<li>Chuyên đề Quản lí thu, chi trong gia đình · Tổng <strong>10,00 điểm</strong>.</li>" +
              "</ul>" +
            "</div>" +
            '<button type="button" class="btn btn-primary" data-action="start-exam-preset" data-preset="ktpl12-thpt2025">Bắt đầu làm đề (50 phút)</button>' +
          "</article>" +

          '<article class="exam-preset-card">' +
            "<div>" +
              '<span class="badge badge-su12">Lịch sử 12 · Đề luyện mở rộng</span>' +
              "<h3>Đề luyện tổng hợp Lịch sử 12 (40 câu — 60 phút)</h3>" +
              '<ul class="exam-spec-list">' +
                "<li>32 câu Trắc nghiệm nhiều lựa chọn + 8 câu Tư liệu Đúng/Sai (tổng 64 lệnh hỏi chuyên sâu).</li>" +
                "<li>Quy đổi tự động về thang điểm <strong>10,00</strong> kèm thống kê điểm yếu theo từng bài.</li>" +
              "</ul>" +
            "</div>" +
            '<button type="button" class="btn" data-action="start-exam-preset" data-preset="su12-40">Làm đề tổng hợp (60 phút)</button>' +
          "</article>" +
        "</section>" +

        '<section class="panel-card">' +
          "<h3>⚙️ Tự tạo Đề thi Tùy chỉnh</h3>" +
          '<p class="panel-desc">Tùy chọn môn học, số lượng câu MCQ, số câu Đúng/Sai và thời gian làm bài phù hợp nhu cầu ôn luyện nhanh.</p>' +
          '<div class="filter-grid">' +
            '<div class="field-group">' +
              '<label class="field-label" for="customExamSubject">Môn học</label>' +
              '<select id="customExamSubject" class="field-control">' +
                catalog.subjects.map(function (s) {
                  return '<option value="' + escapeHtml(s.id) + '"' + (cfg.subjectId === s.id ? " selected" : "") + ">" + escapeHtml(s.name) + "</option>";
                }).join("") +
                '<option value="all"' + (cfg.subjectId === "all" ? " selected" : "") + ">Tổng hợp cả 3 môn</option>" +
              "</select>" +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label" for="customExamMcq">Số câu Trắc nghiệm A–D</label>' +
              '<input type="number" id="customExamMcq" class="field-control" min="0" max="100" value="' + Number(cfg.mcqCount) + '" />' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label" for="customExamTf">Số câu Đúng/Sai (4 mệnh đề)</label>' +
              '<input type="number" id="customExamTf" class="field-control" min="0" max="30" value="' + Number(cfg.tfCount) + '" />' +
            "</div>" +
            '<div class="field-group">' +
              '<label class="field-label" for="customExamMin">Thời gian (phút)</label>' +
              '<input type="number" id="customExamMin" class="field-control" min="5" max="180" value="' + Number(cfg.minutes) + '" />' +
            "</div>" +
            '<div class="field-group">' +
              '<button type="button" class="btn btn-primary" data-action="start-custom-exam">Tạo đề &amp; Bắt đầu tính giờ</button>' +
            "</div>" +
          "</div>" +
        "</section>" +
        historyHtml
      );
    }

    if (ex.status === "active") {
      var curIdx = Math.max(0, Math.min(ex.allIds.length - 1, ex.currentIndex));
      ex.currentIndex = curIdx;
      var qid = ex.allIds[curIdx];
      var q = catalog.questionsById[qid];

      var answeredFullCount = 0;
      ex.allIds.forEach(function (id) {
        var item = catalog.questionsById[id];
        if (!item) return;
        if (item.format === "mcq") {
          if (typeof ex.mcqAnswers[id] === "number") answeredFullCount++;
        } else {
          var sc = scoreTrueFalseQuestion(item, ex.tfAnswers[id]);
          if (sc.allAnswered) answeredFullCount++;
        }
      });

      var timerCls = "exam-timer";
      if (ex.remainingSeconds <= 60) timerCls += " is-critical";
      else if (ex.remainingSeconds <= 300) timerCls += " is-warning";

      var stickyHeaderHtml =
        '<div class="exam-sticky-bar">' +
          "<div>" +
            "<strong>" + escapeHtml(ex.title) + "</strong>" +
            '<div style="font-size:12.5px;color:var(--text-muted);">Đã hoàn thành đủ: <strong>' + answeredFullCount + " / " + ex.allIds.length + "</strong> câu</div>" +
          "</div>" +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<div class="' + timerCls + '" id="examTimerDisplay" aria-live="off">⏱ ' + formatDuration(ex.remainingSeconds) + "</div>" +
            '<button type="button" class="btn btn-success" data-action="exam-request-submit">Nộp bài &amp; Chấm điểm</button>' +
            '<button type="button" class="btn btn-sm btn-danger" data-action="exam-abort">Thoát</button>' +
          "</div>" +
        "</div>";

      var navHtml =
        '<div class="navigator-strip">' +
          ex.allIds.map(function (id, idx) {
            var item = catalog.questionsById[id];
            var isCur = idx === curIdx;
            var isDone = false;
            var isPartial = false;
            if (item && item.format === "mcq") {
              isDone = typeof ex.mcqAnswers[id] === "number";
            } else if (item) {
              var stf = scoreTrueFalseQuestion(item, ex.tfAnswers[id]);
              isDone = stf.allAnswered;
              isPartial = stf.answeredCount > 0 && !stf.allAnswered;
            }
            var cls = "q-dot" +
              (isCur ? " is-current" : "") +
              (isDone ? " is-answered" : (isPartial ? " is-partial" : "")) +
              (ex.flagged[id] ? " is-flagged" : "");
            var prefix = item && item.format === "true_false" ? "ĐS" : "";
            return (
              '<button type="button" class="' + cls + '" data-action="exam-jump-index" data-index="' + idx + '">' +
                prefix + (idx + 1) +
              "</button>"
            );
          }).join("") +
        "</div>";

      var passage = catalog.getPassageForQuestion(q);
      var examSiblings = passage
        ? ex.allIds
            .map(function (id) { return catalog.questionsById[id]; })
            .filter(function (iq) { return iq && iq.scopedPassageKey === q.scopedPassageKey; })
        : [];
      var passageHtml = passage ? renderPassageCardHtml(q, examSiblings, q.id, "exam-jump-qid") : "";

      var isFlagged = Boolean(ex.flagged[q.id]);
      var isPart2 = q.format === "true_false";
      var interactionHtml = "";

      if (!isPart2) {
        var perm = ex.optionPerms[q.id] || [0, 1, 2, 3];
        var shuf = buildShuffledMcq(q, perm);
        var chosenOrig = ex.mcqAnswers[q.id];
        interactionHtml =
          '<div class="mcq-options-list">' +
            shuf.displayOptions.map(function (opt) {
              var sel = chosenOrig === opt.origIndex;
              return (
                '<button type="button" class="mcq-option-btn' + (sel ? " is-selected" : "") + '" data-action="exam-pick-mcq" data-qid="' +
                  escapeHtml(q.id) + '" data-orig-idx="' + opt.origIndex + '">' +
                  '<span class="mcq-letter">' + escapeHtml(opt.letter) + "</span>" +
                  '<span class="mcq-option-content">' + formatRichText(opt.text) + "</span>" +
                "</button>"
              );
            }).join("") +
          "</div>";
      } else {
        var curTf = ex.tfAnswers[q.id] || {};
        interactionHtml =
          '<div class="tf-widget">' +
            '<div class="tf-scoring-rule-hint">' +
              "<span><strong>Phần II — Đúng/Sai:</strong> Chọn Đúng hoặc Sai cho cả 4 mệnh đề a, b, c, d (tối đa 1,00đ/câu)</span>" +
            "</div>" +
            q.statements.map(function (stmt) {
              var v = curTf[stmt.label];
              return (
                '<div class="tf-row">' +
                  '<div class="tf-row-main">' +
                    '<div class="tf-stmt-body">' +
                      '<span class="tf-stmt-label">' + escapeHtml(stmt.label) + ")</span>" +
                      '<div class="tf-stmt-text">' + formatRichText(stmt.text) + "</div>" +
                    "</div>" +
                    '<div class="tf-toggle-group">' +
                      '<button type="button" class="tf-pill' + (v === true ? " is-active-true" : "") + '" data-action="exam-toggle-tf" data-qid="' +
                        escapeHtml(q.id) + '" data-label="' + escapeHtml(stmt.label) + '" data-val="true">Đúng</button>' +
                      '<button type="button" class="tf-pill' + (v === false ? " is-active-false" : "") + '" data-action="exam-toggle-tf" data-qid="' +
                        escapeHtml(q.id) + '" data-label="' + escapeHtml(stmt.label) + '" data-val="false">Sai</button>' +
                    "</div>" +
                  "</div>" +
                "</div>"
              );
            }).join("") +
          "</div>";
      }

      var isDialogue = q.topicId.indexOf("p3") !== -1 || /\n\s*[a-e][\.\)]\s+/i.test(q.stem);
      var stemHtml = isPart2
        ? '<div class="stem-case-box"><div class="stem-case-label">📜 Tư liệu / Tình huống Phần II</div><div>' + formatRichText(q.stem) + "</div></div>"
        : '<div class="question-stem' + (isDialogue ? " is-dialogue-stem" : "") + '">' + formatRichText(q.stem) + "</div>";

      return (
        stickyHeaderHtml +
        navHtml +
        '<div class="question-workspace' + (passage ? " has-passage" : "") + '">' +
          passageHtml +
          '<article class="question-card">' +
            '<div class="question-card-top">' +
              '<div class="question-badges">' +
                '<span class="badge ' + (isPart2 ? "badge-tf" : "badge-anh12") + '">' +
                  (isPart2 ? "Phần II · Đúng/Sai (Tối đa 1,00đ)" : "Phần I · Trắc nghiệm A–D (0,25đ)") +
                "</span>" +
                '<span class="badge badge-neutral">Câu ' + (curIdx + 1) + " / " + ex.allIds.length + "</span>" +
              "</div>" +
              '<button type="button" class="btn btn-sm flag-btn ' + (isFlagged ? "is-flagged" : "") + '" data-action="exam-toggle-flag" data-qid="' + escapeHtml(q.id) + '">' +
                (isFlagged ? "⚑ Đã đặt cờ xem lại" : "⚑ Đặt cờ xem lại") +
              "</button>" +
            "</div>" +
            stemHtml +
            interactionHtml +
            '<div class="question-footer-nav">' +
              '<button type="button" class="btn" data-action="exam-prev"' + (curIdx === 0 ? " disabled" : "") + ">&larr; Câu trước</button>" +
              '<button type="button" class="btn btn-primary" data-action="exam-next"' + (curIdx >= ex.allIds.length - 1 ? " disabled" : "") + ">Câu tiếp theo &rarr;</button>" +
            "</div>" +
          "</article>" +
        "</div>"
      );
    }

    // Post-Exam Finished Report & Full Review
    var res = ex.result;
    if (!res) return "";

    var weakTopicsHtml = res.topicStats
      .filter(function (ts) { return ts.earned < ts.max; })
      .slice(0, 5)
      .map(function (ts) {
        return (
          '<div class="weak-topic-item">' +
            "<div>" +
              "<strong>" + escapeHtml(ts.topicTitle) + "</strong>" +
              '<div style="font-size:12px;color:var(--text-muted);">Đạt ' + formatScoreVN(ts.earned) + " / " + formatScoreVN(ts.max) + " điểm (" + ts.pct + "%)</div>" +
            "</div>" +
            '<button type="button" class="btn btn-sm btn-primary" data-action="practice-topic" data-subject="' +
              escapeHtml(ts.subjectId) + '" data-topic="' + escapeHtml(ts.topicId) + '">Ôn lại bài này</button>' +
          "</div>"
        );
      })
      .join("");

    var filteredReviewItems = res.items.filter(function (it) {
      if (ex.reviewFilter === "imperfect" && it.isPerfect) return false;
      if (ex.reviewFilter === "flagged" && !it.flagged) return false;
      if (ex.reviewFilter === "audit" && it.question.audit.status === "verified") return false;
      return true;
    });

    var reviewCardsHtml = filteredReviewItems
      .map(function (it) {
        var q = it.question;
        var passage = catalog.getPassageForQuestion(q);
        var bodyHtml = "";

        if (q.format === "mcq") {
          bodyHtml =
            '<div class="mcq-options-list" style="margin:10px 0;">' +
              it.shuffled.displayOptions.map(function (opt) {
                var isTrue = opt.origIndex === q.answerIndex;
                var isPicked = it.chosenOrig === opt.origIndex;
                var cls = "mcq-option-btn" + (isTrue ? " is-correct-option" : (isPicked ? " is-wrong-choice" : ""));
                return (
                  '<div class="' + cls + '">' +
                    '<span class="mcq-letter">' + escapeHtml(opt.letter) + "</span>" +
                    '<span class="mcq-option-content">' +
                      formatRichText(opt.text) +
                      (isTrue ? ' <span class="badge badge-verified">✓ Đáp án đúng</span>' : "") +
                      (isPicked && !isTrue ? ' <span class="badge badge-corrected">✗ Lựa chọn của bạn</span>' : "") +
                    "</span>" +
                  "</div>"
                );
              }).join("") +
            "</div>";
        } else {
          bodyHtml =
            '<div class="tf-widget" style="margin:10px 0;">' +
              q.statements.map(function (stmt, sIdx) {
                var d = it.tfResult.details[sIdx];
                return (
                  '<div class="tf-row ' + (d.isCorrect ? "is-row-correct" : "is-row-wrong") + '">' +
                    '<div style="display:flex;justify-content:space-between;gap:10px;">' +
                      "<div><strong>" + escapeHtml(stmt.label) + ")</strong> " + formatRichText(stmt.text) + "</div>" +
                      '<div style="display:flex;gap:6px;flex-shrink:0;">' +
                        '<span class="badge ' + (d.isCorrect ? "badge-verified" : "badge-corrected") + '">' +
                          "Bạn chọn: " + (d.isAnswered ? (d.chosen ? "Đúng" : "Sai") : "Bỏ trống") +
                        "</span>" +
                        '<span class="badge badge-neutral">Đáp án: ' + (d.expected ? "ĐÚNG" : "SAI") + "</span>" +
                      "</div>" +
                    "</div>" +
                    (stmt.explanation ? '<div class="tf-stmt-feedback">' + formatRichText(stmt.explanation) + "</div>" : "") +
                  "</div>"
                );
              }).join("") +
            "</div>";
        }

        return (
          '<article class="question-card" style="margin-bottom:14px;">' +
            '<div class="question-card-top">' +
              '<div class="question-badges">' +
                '<span class="badge badge-neutral">Câu ' + (it.index + 1) + "</span>" +
                '<span class="badge ' + (it.isPerfect ? "badge-verified" : (it.earnedPoints > 0 ? "badge-flawed" : "badge-corrected")) + '">' +
                  "+" + formatScoreVN(it.earnedPoints) + " / " + formatScoreVN(it.maxPoints) + "đ" +
                "</span>" +
                (it.flagged ? '<span class="badge badge-flawed">⚑ Đã đặt cờ</span>' : "") +
                renderAuditStatusBadge(q.audit.status) +
              "</div>" +
              '<span style="font-size:12px;color:var(--text-muted);">' + escapeHtml(q.topicTitle) + "</span>" +
            "</div>" +
            (passage
              ? '<details style="margin-bottom:10px;background:var(--bg-surface-alt);padding:9px 12px;border-radius:8px;border:1px solid var(--border-light);">' +
                  '<summary style="cursor:pointer;font-weight:700;font-size:12.5px;color:var(--brand-primary);">📖 Xem bài đọc: ' + escapeHtml(passage.title) + "</summary>" +
                  '<div style="margin-top:8px;font-size:13.8px;">' + formatRichText(passage.body, { isPassage: true, preserveParagraphs: true }) + "</div>" +
                "</details>"
              : "") +
            '<div class="question-stem">' + formatRichText(q.stem) + "</div>" +
            bodyHtml +
            renderPostAnswerAuditAndExplanation(q, true, it.shuffled) +
          "</article>"
        );
      })
      .join("");

    return (
      '<section class="exam-result-hero">' +
        '<div class="exam-score-circle">' +
          '<div class="exam-score-big">' + formatScoreVN(res.score10) + "</div>" +
          '<div class="exam-score-unit">THANG 10,00</div>' +
        "</div>" +
        "<div>" +
          '<span class="badge badge-verified">Đã hoàn thành &amp; Lưu lịch sử</span>' +
          '<h2 style="margin:6px 0 8px;font-size:22px;">' + escapeHtml(ex.title) + "</h2>" +
          '<div style="display:flex;flex-wrap:wrap;gap:14px;font-size:13.8px;color:var(--text-secondary);margin-bottom:14px;">' +
            "<span><strong>Điểm gốc:</strong> " + formatScoreVN(res.earnedPoints) + " / " + formatScoreVN(res.maxPoints) + "đ</span>" +
            "<span><strong>Phần I (MCQ):</strong> đúng " + res.mcqCorrect + "/" + res.mcqTotal + " câu (" + formatScoreVN(res.mcqPoints) + "đ)</span>" +
            (res.tfTotal > 0
              ? "<span><strong>Phần II (Đúng/Sai):</strong> " + formatScoreVN(res.tfPoints) + " / " + formatScoreVN(res.tfTotal) + "đ " +
                "(4/4: " + res.tfBuckets[4] + " · 3/4: " + res.tfBuckets[3] + " · 2/4: " + res.tfBuckets[2] + " · 1/4: " + res.tfBuckets[1] + " · 0/4: " + res.tfBuckets[0] + ")</span>"
              : "") +
            "<span><strong>Thời gian làm:</strong> " + formatDuration(res.durationSec) + "</span>" +
          "</div>" +
          '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
            '<button type="button" class="btn btn-primary" data-action="exam-back-lobby">Chọn đề thi thử khác</button>' +
            '<button type="button" class="btn" data-action="start-exam-preset" data-preset="' + escapeHtml(ex.presetId || "su12-thpt2025") + '">Thi lại đề cấu trúc này (Đổi câu mới)</button>' +
            '<button type="button" class="btn btn-warning" data-action="nav-view" data-view="mistakes">Ôn các câu sai vừa lưu</button>' +
          "</div>" +
        "</div>" +
      "</section>" +

      (weakTopicsHtml
        ? '<section class="panel-card" style="margin-bottom:20px;">' +
            "<h3>📉 Phân tích Chuyên đề mất điểm trong đề này</h3>" +
            '<div class="weak-topic-list" style="margin-top:10px;">' + weakTopicsHtml + "</div>" +
          "</section>"
        : "") +

      '<div class="session-toolbar">' +
        '<h3 style="margin:0;">Chi tiết Đáp án &amp; Lời giải sau thi (' + filteredReviewItems.length + " câu)</h3>" +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;">' +
          '<button type="button" class="chip ' + (ex.reviewFilter === "all" ? "is-active" : "") + '" data-action="exam-review-filter" data-filter="all">Tất cả (' + res.items.length + ")</button>" +
          '<button type="button" class="chip ' + (ex.reviewFilter === "imperfect" ? "is-active" : "") + '" data-action="exam-review-filter" data-filter="imperfect">Câu mất điểm (' + res.imperfectCount + ")</button>" +
          '<button type="button" class="chip ' + (ex.reviewFilter === "flagged" ? "is-active" : "") + '" data-action="exam-review-filter" data-filter="flagged">Câu đặt cờ ⚑</button>' +
          '<button type="button" class="chip ' + (ex.reviewFilter === "audit" ? "is-active" : "") + '" data-action="exam-review-filter" data-filter="audit">Câu có Đính chính / Lỗi đề</button>' +
        "</div>" +
      "</div>" +
      reviewCardsHtml
    );
  }

  /* ---- View 5: Topic Summaries & Key Points (Tóm tắt Chuyên đề) ---- */
  function renderTopicsView() {
    var tv = ui.topicsView;
    var parts = catalog.parts.filter(function (p) {
      return tv.subjectId === "all" || p.subjectId === tv.subjectId;
    });
    var list = catalog.topics.filter(function (t) {
      if (tv.subjectId !== "all" && t.subjectId !== tv.subjectId) return false;
      if (tv.partId !== "all" && t.partId !== tv.partId) return false;
      return true;
    });

    var cards = list
      .map(function (t) {
        var prog = computeTopicProgress(t);
        var passageKeys = Object.keys(t.passages || {});
        return (
          '<article class="topic-summary-card">' +
            "<div>" +
              '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;margin-bottom:8px;">' +
                '<span class="badge ' + escapeHtml(t.badgeClass) + '">' + escapeHtml(t.subjectName) + "</span>" +
                '<span class="badge badge-neutral">' + t.questions.length + " câu (" + t.mcqCount + " MCQ" + (t.tfCount ? " · " + t.tfCount + " Đúng/Sai" : "") + ")</span>" +
              "</div>" +
              '<div style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;">' + escapeHtml(t.sourceDoc) + "</div>" +
              '<h3 style="margin:0 0 8px;font-size:16.5px;">' + escapeHtml(t.title) + "</h3>" +
              (t.summary ? '<p style="margin:0 0 10px;font-size:13.5px;color:var(--text-secondary);">' + formatRichText(t.summary) + "</p>" : "") +
              (t.keyPoints.length > 0
                ? '<ul class="keypoints-list">' +
                    t.keyPoints.map(function (kp) { return "<li>" + formatRichText(kp) + "</li>"; }).join("") +
                  "</ul>"
                : "") +
              (passageKeys.length > 0
                ? '<div style="margin-top:10px;font-size:12.5px;color:var(--brand-primary);font-weight:600;">📖 Kèm ' + passageKeys.length + " bài đọc / đoạn văn ngữ liệu</div>"
                : "") +
            "</div>" +

            "<div>" +
              '<div class="progress-bar-wrap" style="margin-bottom:12px;">' +
                '<div class="progress-bar-labels">' +
                  "<span>Đã luyện " + prog.practiced + "/" + prog.total + " câu</span>" +
                  "<span>" + (prog.accuracyPct !== null ? "Chính xác " + prog.accuracyPct + "%" : "Chưa làm") + "</span>" +
                "</div>" +
                '<div class="progress-track"><div class="progress-fill" style="width:' + prog.completionPct + "%;background:" + escapeHtml(t.subjectColor) + '"></div></div>' +
              "</div>" +
              '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
                '<button type="button" class="btn btn-sm btn-primary" data-action="practice-topic" data-subject="' + escapeHtml(t.subjectId) + '" data-topic="' + escapeHtml(t.id) + '">Luyện chuyên đề này</button>' +
                (t.tfCount > 0
                  ? '<button type="button" class="btn btn-sm" data-action="practice-topic-tf" data-subject="' + escapeHtml(t.subjectId) + '" data-topic="' + escapeHtml(t.id) + '">Chỉ luyện Đúng/Sai (' + t.tfCount + ")</button>"
                  : "") +
                (t.auditCount > 0
                  ? '<button type="button" class="btn btn-sm btn-warning" data-action="audit-topic" data-subject="' + escapeHtml(t.subjectId) + '" data-topic="' + escapeHtml(t.id) + '">⚑ ' + t.auditCount + " kiểm nghiệm</button>"
                  : "") +
              "</div>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");

    return (
      '<div class="section-head">' +
        "<div>" +
          '<h2 class="section-title">📚 Đề cương Tóm tắt Chuyên đề &amp; Trọng tâm Kiến thức</h2>' +
          '<p class="section-subtitle">Hệ thống hóa luận điểm cốt lõi SGK GDPT 2018 trước khi bước vào luyện câu hỏi</p>' +
        "</div>" +
      "</div>" +
      '<section class="filter-panel">' +
        '<div class="filter-grid">' +
          '<div class="field-group">' +
            '<label class="field-label" for="topicsSubjSelect">Môn học</label>' +
            '<select id="topicsSubjSelect" class="field-control" data-filter-change="topics-subject">' +
              '<option value="all"' + (tv.subjectId === "all" ? " selected" : "") + ">Tất cả 3 môn (" + catalog.topics.length + " chuyên đề)</option>" +
              catalog.subjects.map(function (s) {
                return '<option value="' + escapeHtml(s.id) + '"' + (tv.subjectId === s.id ? " selected" : "") + ">" + escapeHtml(s.name) + " (" + s.topics.length + " chuyên đề)</option>";
              }).join("") +
            "</select>" +
          "</div>" +
          '<div class="field-group">' +
            '<label class="field-label" for="topicsPartSelect">Nguồn tài liệu</label>' +
            '<select id="topicsPartSelect" class="field-control" data-filter-change="topics-part">' +
              '<option value="all"' + (tv.partId === "all" ? " selected" : "") + ">Tất cả nguồn tài liệu</option>" +
              parts.map(function (p) {
                return '<option value="' + escapeHtml(p.partId) + '"' + (tv.partId === p.partId ? " selected" : "") + ">" + escapeHtml(p.sourceDoc) + "</option>";
              }).join("") +
            "</select>" +
          "</div>" +
        "</div>" +
      "</section>" +
      '<section class="topics-grid">' + cards + "</section>"
    );
  }

  /* ---- View 6: Mistake Bank & Bookmarks (Ngân hàng Câu sai & Đánh dấu ★) ---- */
  function renderMistakesView() {
    var mv = ui.mistakesView;
    var ua = computeUserAnalytics();

    var sourceIds = mv.tab === "mistakes"
      ? ua.activeMistakeIds
      : (mv.tab === "bookmarks" ? ua.bookmarkIds : ua.personalAuditIds);

    var items = sourceIds
      .map(function (id) { return catalog.questionsById[id]; })
      .filter(function (q) {
        return q && (mv.subjectId === "all" || q.subjectId === mv.subjectId);
      });

    var cards = items
      .map(function (q) {
        var passage = catalog.getPassageForQuestion(q);
        var mInfo = userState.mistakes[q.id];
        var pa = userState.personalAudit[q.id] || {};
        var ansSummary = q.format === "mcq"
          ? "Đáp án chuẩn: <strong>" + LETTERS[q.answerIndex] + ". " + escapeHtml(q.options[q.answerIndex]) + "</strong>"
          : "Đáp án chuẩn: " + q.statements.map(function (s) { return "<strong>" + escapeHtml(s.label) + ") " + (s.answer ? "Đúng" : "Sai") + "</strong>"; }).join(" · ");

        return (
          '<article class="question-card" style="margin-bottom:14px;">' +
            '<div class="question-card-top">' +
              '<div class="question-badges">' +
                '<span class="badge ' + escapeHtml(q.badgeClass) + '">' + escapeHtml(q.subjectName) + "</span>" +
                '<span class="badge badge-neutral">' + escapeHtml(q.numberLabel) + "</span>" +
                (mInfo ? '<span class="badge badge-corrected">Sai ' + mInfo.wrongCount + " lần</span>" : "") +
                renderAuditStatusBadge(q.audit.status) +
              "</div>" +
              '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="btn btn-sm btn-primary" data-action="open-single-in-practice" data-qid="' + escapeHtml(q.id) + '">Luyện lại câu này</button>' +
                (mv.tab === "mistakes"
                  ? '<button type="button" class="btn btn-sm" data-action="remove-mistake" data-qid="' + escapeHtml(q.id) + '">Đã thuộc / Xoá</button>'
                  : "") +
                (mv.tab === "bookmarks"
                  ? '<button type="button" class="btn btn-sm" data-action="toggle-bookmark" data-qid="' + escapeHtml(q.id) + '">Bỏ dấu ★</button>'
                  : "") +
              "</div>" +
            "</div>" +
            '<div class="question-topic-crumb">' + escapeHtml(q.sourceDoc) + " &rsaquo; <strong>" + escapeHtml(q.topicTitle) + "</strong></div>" +
            (passage
              ? '<details style="margin-bottom:10px;background:var(--bg-surface-alt);padding:9px 12px;border-radius:8px;border:1px solid var(--border-light);">' +
                  '<summary style="cursor:pointer;font-weight:700;font-size:12.5px;color:var(--brand-primary);">📖 Xem bài đọc đi kèm: ' + escapeHtml(passage.title) + "</summary>" +
                  '<div style="margin-top:8px;font-size:13.8px;">' + formatRichText(passage.body, { isPassage: true, preserveParagraphs: true }) + "</div>" +
                "</details>"
              : "") +
            '<div class="question-stem">' + formatRichText(q.stem) + "</div>" +
            (pa.note
              ? '<div class="feedback-panel" style="margin-bottom:10px;border-left:3px solid var(--brand-primary);"><strong>📝 Ghi chú của bạn:</strong> ' + formatRichText(pa.note) + "</div>"
              : "") +
            '<details style="background:var(--bg-surface-alt);padding:11px 14px;border-radius:10px;border:1px solid var(--border-light);">' +
              '<summary style="cursor:pointer;font-weight:700;font-size:13.5px;">Xem đáp án &amp; giải thích chi tiết</summary>' +
              '<div style="margin-top:10px;font-size:14px;">' +
                '<div style="margin-bottom:8px;">' + ansSummary + "</div>" +
                (q.explanation ? "<div>" + formatRichText(q.explanation) + "</div>" : "") +
              "</div>" +
            "</details>" +
          "</article>"
        );
      })
      .join("");

    return (
      '<div class="section-head">' +
        "<div>" +
          '<h2 class="section-title">🔖 Ngân hàng Câu sai, Đánh dấu ★ &amp; Ghi chú Cá nhân</h2>' +
          '<p class="section-subtitle">Tự động gom mọi câu bạn làm sai hoặc chưa đạt đủ 4/4 mệnh đề Đúng/Sai để ôn tập dứt điểm</p>' +
        "</div>" +
        (items.length > 0
          ? '<button type="button" class="btn btn-primary" data-action="practice-mistake-tab">Luyện toàn bộ ' + items.length + " câu trong danh sách này</button>"
          : "") +
      "</div>" +

      '<div class="session-toolbar">' +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
          '<button type="button" class="chip ' + (mv.tab === "mistakes" ? "is-active" : "") + '" data-action="mistakes-switch-tab" data-tab="mistakes">Câu cần khắc phục (' + ua.activeMistakeCount + ")</button>" +
          '<button type="button" class="chip ' + (mv.tab === "bookmarks" ? "is-active" : "") + '" data-action="mistakes-switch-tab" data-tab="bookmarks">Đã đánh dấu ★ (' + ua.bookmarkCount + ")</button>" +
          '<button type="button" class="chip ' + (mv.tab === "personal_audit" ? "is-active" : "") + '" data-action="mistakes-switch-tab" data-tab="personal_audit">Tự kiểm nghiệm &amp; Ghi chú (' + ua.personalAuditCount + ")</button>" +
        "</div>" +
        '<select class="field-control" style="max-width:240px;" data-filter-change="mistakes-subject">' +
          '<option value="all"' + (mv.subjectId === "all" ? " selected" : "") + ">Tất cả môn</option>" +
          catalog.subjects.map(function (s) {
            return '<option value="' + escapeHtml(s.id) + '"' + (mv.subjectId === s.id ? " selected" : "") + ">" + escapeHtml(s.name) + "</option>";
          }).join("") +
        "</select>" +
      "</div>" +

      (items.length > 0
        ? cards
        : '<div class="empty-card">' +
            "<h3>Danh sách này hiện đang trống</h3>" +
            "<p>Khi bạn làm sai câu hỏi trong Luyện tập / Thi thử hoặc bấm lưu ★, câu hỏi sẽ tự động xuất hiện tại đây.</p>" +
            '<button type="button" class="btn btn-primary" data-action="nav-view" data-view="practice">Đi tới Luyện tập</button>' +
          "</div>")
    );
  }

  /* ------------------------------------------------------------------------
     8. Master DOM Render, Global Search (Cmd+K), Modals, & Event Delegation
     ------------------------------------------------------------------------ */

  function applyTheme(theme) {
    userState.theme = theme === "dark" ? "dark" : "light";
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-theme", userState.theme);
    }
    savePersistedState(userState);
  }

  function updateTopbarBadges() {
    if (typeof document === "undefined") return;
    var auditBadge = document.getElementById("navAuditBadge");
    if (auditBadge) {
      auditBadge.textContent = String(catalog.stats.totalAuditFindings);
    }
    var mistakeBadge = document.getElementById("navMistakeBadge");
    if (mistakeBadge) {
      var cnt = computeUserAnalytics().activeMistakeCount;
      mistakeBadge.textContent = String(cnt);
      mistakeBadge.hidden = cnt === 0;
    }
    var navBtns = document.querySelectorAll("#mainNav .nav-btn");
    for (var i = 0; i < navBtns.length; i++) {
      var btn = navBtns[i];
      var v = btn.getAttribute("data-view");
      if (v === ui.view) btn.classList.add("is-active");
      else btn.classList.remove("is-active");
    }
  }

  function renderApp() {
    if (typeof document === "undefined") return;
    updateTopbarBadges();
    var mainEl = document.getElementById("appMain");
    if (!mainEl) return;

    if (ui.view === "dashboard") mainEl.innerHTML = renderDashboardView();
    else if (ui.view === "practice") mainEl.innerHTML = renderPracticeView();
    else if (ui.view === "audit") mainEl.innerHTML = renderAuditCenterView();
    else if (ui.view === "exam") mainEl.innerHTML = renderExamView();
    else if (ui.view === "topics") mainEl.innerHTML = renderTopicsView();
    else if (ui.view === "mistakes") mainEl.innerHTML = renderMistakesView();
    else mainEl.innerHTML = renderDashboardView();

    // Wire audit quick search input live without losing cursor focus
    var auditInput = document.getElementById("auditQueryInput");
    if (auditInput) {
      auditInput.addEventListener("input", function (e) {
        ui.audit.query = e.target.value || "";
        ui.audit.pageLimit = 40;
        var pos = e.target.selectionStart;
        renderApp();
        var nextInput = document.getElementById("auditQueryInput");
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }
  }

  function showToast(message) {
    if (typeof document === "undefined") return;
    var stack = document.getElementById("toastStack");
    if (!stack) return;
    var el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2800);
  }

  /* ---- Confirm Modal ---- */
  var activeConfirmCallback = null;

  function openConfirmModal(title, bodyHtml, confirmLabel, onConfirm) {
    if (typeof document === "undefined") {
      if (typeof onConfirm === "function") onConfirm();
      return;
    }
    var modal = document.getElementById("confirmModal");
    var titleEl = document.getElementById("confirmModalTitle");
    var bodyEl = document.getElementById("confirmModalBody");
    var actionsEl = document.getElementById("confirmModalActions");
    if (!modal || !titleEl || !bodyEl || !actionsEl) return;

    activeConfirmCallback = onConfirm;
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    actionsEl.innerHTML =
      '<button type="button" class="btn" data-action="close-confirm-modal">Hủy</button>' +
      '<button type="button" class="btn btn-primary" data-action="accept-confirm-modal">' + escapeHtml(confirmLabel || "Xác nhận") + "</button>";
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  function closeConfirmModal() {
    if (typeof document === "undefined") return;
    var modal = document.getElementById("confirmModal");
    if (modal) {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    }
    activeConfirmCallback = null;
  }

  /* ---- Global Search Modal (Cmd+K / Ctrl+K) ---- */
  function renderSearchResults() {
    if (typeof document === "undefined") return;
    var container = document.getElementById("globalSearchResults");
    if (!container) return;

    var qNorm = normalizeSearchText(ui.search.query);
    var sf = ui.search.subjectFilter;

    var matches = catalog.questions.filter(function (q) {
      if (sf === "audit") {
        if (q.audit.status === "verified" && !q.hasRefDiscrepancy) return false;
      } else if (sf !== "all" && q.subjectId !== sf) {
        return false;
      }
      if (!qNorm) return true;
      var terms = qNorm.split(" ").filter(Boolean);
      for (var i = 0; i < terms.length; i++) {
        if (q.searchBlob.indexOf(terms[i]) === -1) return false;
      }
      return true;
    });

    var topMatches = matches.slice(0, 35);
    if (topMatches.length === 0) {
      container.innerHTML =
        '<div class="empty-card" style="padding:22px;">Không tìm thấy câu hỏi nào khớp từ khóa <strong>' +
        escapeHtml(ui.search.query) + "</strong>.</div>";
      return;
    }

    container.innerHTML =
      '<div style="font-size:12px;color:var(--text-muted);padding:2px 4px;">Tìm thấy <strong>' +
      matches.length + "</strong> câu hỏi phù hợp (hiển thị " + topMatches.length + " kết quả đầu):</div>" +
      topMatches
        .map(function (q) {
          var snippet = q.stem.length > 175 ? q.stem.slice(0, 175) + "..." : q.stem;
          return (
            '<button type="button" class="search-result-item" data-action="search-pick-question" data-qid="' + escapeHtml(q.id) + '">' +
              '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px;">' +
                '<span class="badge ' + escapeHtml(q.badgeClass) + '">' + escapeHtml(q.subjectName) + "</span>" +
                '<span class="badge badge-neutral">' + escapeHtml(q.numberLabel) + "</span>" +
                '<span class="badge badge-neutral">' + (q.format === "true_false" ? "Đúng/Sai" : "MCQ") + "</span>" +
                (q.audit.status !== "verified" ? renderAuditStatusBadge(q.audit.status) : "") +
              "</div>" +
              '<div style="font-size:13.5px;font-weight:600;color:var(--text-primary);">' + escapeHtml(snippet) + "</div>" +
              '<div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">' + escapeHtml(q.topicTitle) + "</div>" +
            "</button>"
          );
        })
        .join("");
  }

  function openSearchModal(initialQuery) {
    if (typeof document === "undefined") return;
    var modal = document.getElementById("searchModal");
    var input = document.getElementById("globalSearchInput");
    if (!modal || !input) return;
    ui.search.isOpen = true;
    if (typeof initialQuery === "string") {
      ui.search.query = initialQuery;
    }
    input.value = ui.search.query;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    renderSearchResults();
    setTimeout(function () { input.focus(); }, 15);
  }

  function closeSearchModal() {
    if (typeof document === "undefined") return;
    var modal = document.getElementById("searchModal");
    if (modal) {
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
    }
    ui.search.isOpen = false;
  }

  /* ---- Exam Lifecycle Helpers ---- */
  function stopExamTimer() {
    if (ui.exam.timerId) {
      clearInterval(ui.exam.timerId);
      ui.exam.timerId = null;
    }
  }

  function startExamFromPaper(paper) {
    stopExamTimer();
    var mcqIds = paper.mcqQuestions.map(function (q) { return q.id; });
    var tfIds = paper.tfQuestions.map(function (q) { return q.id; });
    var allIds = mcqIds.concat(tfIds);

    if (allIds.length === 0) {
      showToast("Chưa có câu hỏi cho cấu hình đề thi này.");
      return null;
    }

    var perms = {};
    paper.mcqQuestions.forEach(function (q) {
      // Preserve passage question order, shuffle options accurately
      perms[q.id] = buildShuffledMcq(q, Math.random).perm;
    });

    ui.exam.status = "active";
    ui.exam.presetId = paper.presetId;
    ui.exam.title = paper.title;
    ui.exam.subjectId = paper.subjectId;
    ui.exam.durationMinutes = paper.durationMinutes;
    ui.exam.remainingSeconds = paper.durationMinutes * 60;
    ui.exam.startedAt = Date.now();
    ui.exam.elapsedSeconds = 0;
    ui.exam.mcqIds = mcqIds;
    ui.exam.tfIds = tfIds;
    ui.exam.allIds = allIds;
    ui.exam.currentIndex = 0;
    ui.exam.optionPerms = perms;
    ui.exam.mcqAnswers = {};
    ui.exam.tfAnswers = {};
    ui.exam.flagged = {};
    ui.exam.result = null;
    ui.exam.reviewFilter = "all";

    ui.view = "exam";
    renderApp();

    if (typeof window !== "undefined") {
      ui.exam.timerId = setInterval(function () {
        if (ui.exam.status !== "active") {
          stopExamTimer();
          return;
        }
        ui.exam.remainingSeconds -= 1;
        ui.exam.elapsedSeconds += 1;
        var tEl = typeof document !== "undefined" ? document.getElementById("examTimerDisplay") : null;
        if (tEl) {
          tEl.textContent = "⏱ " + formatDuration(ui.exam.remainingSeconds);
          tEl.className = "exam-timer" +
            (ui.exam.remainingSeconds <= 60 ? " is-critical" : (ui.exam.remainingSeconds <= 300 ? " is-warning" : ""));
        }
        if (ui.exam.remainingSeconds <= 0) {
          finalizeExamSubmission();
        }
      }, 1000);
    }

    return ui.exam;
  }

  function finalizeExamSubmission() {
    stopExamTimer();
    var ex = ui.exam;
    if (ex.status !== "active") return null;

    var mcqCorrect = 0;
    var mcqPoints = 0;
    var tfPoints = 0;
    var tfBuckets = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    var maxPoints = 0;
    var imperfectCount = 0;
    var topicMap = {};

    var items = ex.allIds.map(function (qid, idx) {
      var q = catalog.questionsById[qid];
      var earned = 0;
      var qMax = q.format === "true_false" ? 1.0 : 0.25;
      var isPerfect = false;
      var shuffled = null;
      var chosenOrig = null;
      var tfResult = null;

      if (q.format === "mcq") {
        shuffled = buildShuffledMcq(q, ex.optionPerms[qid] || [0, 1, 2, 3]);
        chosenOrig = typeof ex.mcqAnswers[qid] === "number" ? ex.mcqAnswers[qid] : null;
        isPerfect = chosenOrig === q.answerIndex;
        earned = isPerfect ? 0.25 : 0;
        if (isPerfect) mcqCorrect++;
        mcqPoints += earned;
      } else {
        tfResult = scoreTrueFalseQuestion(q, ex.tfAnswers[qid]);
        earned = tfResult.points;
        isPerfect = tfResult.isPerfect;
        tfPoints += earned;
        var bKey = Math.max(0, Math.min(4, tfResult.correctCount));
        tfBuckets[bKey] = (tfBuckets[bKey] || 0) + 1;
      }

      maxPoints += qMax;
      if (!isPerfect) imperfectCount++;

      // Persist attempt into user records & Mistake Bank
      recordQuestionAttempt(q, earned, qMax, isPerfect);

      if (!topicMap[q.topicId]) {
        topicMap[q.topicId] = {
          topicId: q.topicId,
          topicTitle: q.topicTitle,
          subjectId: q.subjectId,
          earned: 0,
          max: 0,
          pct: 0
        };
      }
      topicMap[q.topicId].earned += earned;
      topicMap[q.topicId].max += qMax;

      return {
        index: idx,
        question: q,
        earnedPoints: earned,
        maxPoints: qMax,
        isPerfect: isPerfect,
        flagged: Boolean(ex.flagged[qid]),
        shuffled: shuffled,
        chosenOrig: chosenOrig,
        tfResult: tfResult
      };
    });

    var earnedPoints = Math.round((mcqPoints + tfPoints) * 100) / 100;
    maxPoints = Math.round(maxPoints * 100) / 100;
    // Note: For official 2025 presets (40 MCQs = 10.00đ, or 24 MCQs + 4 Đúng/Sai = 6.00 + 4.00 = 10.00đ),
    // maxPoints is already 10.00 so score10 === earnedPoints!
    var score10 = maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 1000) / 100 : 0;

    var topicStats = Object.keys(topicMap)
      .map(function (tid) {
        var ts = topicMap[tid];
        ts.pct = ts.max > 0 ? Math.round((ts.earned / ts.max) * 100) : 100;
        return ts;
      })
      .sort(function (a, b) { return a.pct - b.pct; });

    var durationSec = Math.max(1, ex.elapsedSeconds || Math.round((Date.now() - ex.startedAt) / 1000));

    var summary = {
      score10: score10,
      earnedPoints: earnedPoints,
      maxPoints: maxPoints,
      mcqTotal: ex.mcqIds.length,
      mcqCorrect: mcqCorrect,
      mcqPoints: Math.round(mcqPoints * 100) / 100,
      tfTotal: ex.tfIds.length,
      tfPoints: Math.round(tfPoints * 100) / 100,
      tfBuckets: tfBuckets,
      imperfectCount: imperfectCount,
      durationSec: durationSec,
      topicStats: topicStats,
      items: items
    };

    ex.status = "finished";
    ex.result = summary;

    userState.examHistory.unshift({
      id: "exam-" + Date.now(),
      title: ex.title,
      subjectId: ex.subjectId,
      score10: score10,
      earnedPoints: earnedPoints,
      maxPoints: maxPoints,
      totalQuestions: ex.allIds.length,
      durationSec: durationSec,
      finishedAt: new Date().toISOString()
    });
    userState.examHistory = userState.examHistory.slice(0, 30);
    savePersistedState(userState);

    renderApp();
    return summary;
  }

  /* ------------------------------------------------------------------------
     9. Action Dispatcher & Keyboard Shortcuts
     ------------------------------------------------------------------------ */

  function navigateTo(viewName) {
    ui.view = viewName;
    renderApp();
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function startPracticeWithConfig(overrides, customIds, customLabel) {
    var base = {
      subjectId: "all",
      partId: "all",
      topicId: "all",
      format: "all",
      status: "all",
      limit: 0,
      shuffleQuestions: false,
      shuffleOptions: false
    };
    var ov = overrides || {};
    Object.keys(ov).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(base, k)) base[k] = ov[k];
    });
    ui.practice.filters = base;
    ui.practice.customQueueIds = Array.isArray(customIds) ? customIds.slice() : null;
    ui.practice.customQueueLabel = customLabel || "";
    rebuildPracticeQueue(true);
    navigateTo("practice");
  }

  function handleActionClick(action, btn) {
    var qid = btn.getAttribute("data-qid");
    var q = qid ? catalog.questionsById[qid] : null;

    switch (action) {
      case "nav-view":
        navigateTo(btn.getAttribute("data-view") || "dashboard");
        return;

      case "practice-subject":
        startPracticeWithConfig({ subjectId: btn.getAttribute("data-subject") || "all" });
        return;

      case "practice-topic":
        startPracticeWithConfig({
          subjectId: btn.getAttribute("data-subject") || "all",
          topicId: btn.getAttribute("data-topic") || "all"
        });
        return;

      case "practice-topic-tf":
        startPracticeWithConfig({
          subjectId: btn.getAttribute("data-subject") || "all",
          topicId: btn.getAttribute("data-topic") || "all",
          format: "true_false"
        });
        return;

      case "audit-subject":
        ui.audit.subjectId = btn.getAttribute("data-subject") || "all";
        ui.audit.topicId = "all";
        ui.audit.filterMode = "all_findings";
        ui.audit.pageLimit = 40;
        navigateTo("audit");
        return;

      case "audit-topic":
        ui.audit.subjectId = btn.getAttribute("data-subject") || "all";
        ui.audit.topicId = btn.getAttribute("data-topic") || "all";
        ui.audit.filterMode = "all_findings";
        navigateTo("audit");
        return;

      case "clear-custom-queue":
        ui.practice.customQueueIds = null;
        ui.practice.customQueueLabel = "";
        rebuildPracticeQueue(true);
        renderApp();
        return;

      case "reset-practice-filters":
        startPracticeWithConfig({});
        return;

      case "restart-practice":
        rebuildPracticeQueue(true);
        renderApp();
        showToast("Đã tạo lượt luyện tập mới (" + ui.practice.queue.length + " câu).");
        return;

      case "practice-jump-index":
        ui.practice.currentIndex = Number(btn.getAttribute("data-index")) || 0;
        renderApp();
        return;

      case "practice-jump-qid": {
        var idxInQueue = ui.practice.queue.indexOf(qid);
        if (idxInQueue !== -1) {
          ui.practice.currentIndex = idxInQueue;
          renderApp();
        } else if (q) {
          var sibs = catalog.getPassageSiblings(q);
          var ids = sibs.length > 0 ? sibs.map(function (s) { return s.id; }) : [q.id];
          startPracticeWithConfig({ subjectId: q.subjectId, topicId: q.topicId }, ids, q.topicTitle);
          ui.practice.currentIndex = Math.max(0, ids.indexOf(q.id));
          renderApp();
        }
        return;
      }

      case "practice-pick-mcq": {
        if (!q || ui.practice.graded[q.id]) return;
        var origIdx = Number(btn.getAttribute("data-orig-idx"));
        ui.practice.mcqAnswers[q.id] = origIdx;
        ui.practice.graded[q.id] = true;
        var isRight = origIdx === q.answerIndex;
        recordQuestionAttempt(q, isRight ? 0.25 : 0, 0.25, isRight);
        renderApp();
        return;
      }

      case "practice-toggle-tf": {
        if (!q || ui.practice.graded[q.id]) return;
        var lbl = btn.getAttribute("data-label");
        var boolVal = btn.getAttribute("data-val") === "true";
        if (!ui.practice.tfDrafts[q.id]) ui.practice.tfDrafts[q.id] = {};
        ui.practice.tfDrafts[q.id][lbl] = boolVal;
        renderApp();
        return;
      }

      case "practice-grade-tf": {
        if (!q || ui.practice.graded[q.id]) return;
        var resTf = scoreTrueFalseQuestion(q, ui.practice.tfDrafts[q.id]);
        ui.practice.graded[q.id] = true;
        recordQuestionAttempt(q, resTf.points, 1.0, resTf.isPerfect);
        renderApp();
        return;
      }

      case "practice-reveal":
        if (!q) return;
        ui.practice.graded[q.id] = true;
        renderApp();
        return;

      case "practice-retry-one":
        if (!q) return;
        delete ui.practice.graded[q.id];
        delete ui.practice.mcqAnswers[q.id];
        delete ui.practice.tfDrafts[q.id];
        if (q.format === "mcq") {
          ui.practice.optionPerms[q.id] = buildShuffledMcq(q, ui.practice.filters.shuffleOptions ? Math.random : false).perm;
        }
        renderApp();
        return;

      case "practice-prev":
        if (ui.practice.currentIndex > 0) {
          ui.practice.currentIndex -= 1;
          renderApp();
        }
        return;

      case "practice-next":
        if (ui.practice.currentIndex < ui.practice.queue.length - 1) {
          ui.practice.currentIndex += 1;
          renderApp();
        }
        return;

      case "toggle-bookmark":
        if (!q) return;
        if (userState.bookmarks[q.id]) {
          delete userState.bookmarks[q.id];
          showToast("Đã bỏ dấu ★ khỏi " + q.numberLabel);
        } else {
          userState.bookmarks[q.id] = true;
          showToast("★ Đã lưu " + q.numberLabel + " vào danh sách đánh dấu");
        }
        savePersistedState(userState);
        renderApp();
        return;

      case "set-personal-audit": {
        if (!q) return;
        var targetStatus = btn.getAttribute("data-status") || "";
        var curPa = userState.personalAudit[q.id] || { status: "", note: "" };
        curPa.status = curPa.status === targetStatus ? "" : targetStatus;
        curPa.updatedAt = Date.now();
        if (!curPa.status && !curPa.note) {
          delete userState.personalAudit[q.id];
        } else {
          userState.personalAudit[q.id] = curPa;
        }
        savePersistedState(userState);
        renderApp();
        return;
      }

      case "toggle-note-editor":
        if (!q) return;
        if (ui.view === "audit") {
          ui.audit.openNoteEditor[q.id] = !ui.audit.openNoteEditor[q.id];
        } else {
          ui.practice.openNoteEditor[q.id] = !ui.practice.openNoteEditor[q.id];
        }
        renderApp();
        return;

      case "save-personal-note": {
        if (!q || typeof document === "undefined") return;
        var ta = document.getElementById("personalNoteInput_" + q.id);
        var txt = ta ? ta.value.trim() : "";
        var paObj = userState.personalAudit[q.id] || { status: "", note: "" };
        paObj.note = txt;
        paObj.updatedAt = Date.now();
        if (!paObj.status && !paObj.note) {
          delete userState.personalAudit[q.id];
        } else {
          userState.personalAudit[q.id] = paObj;
        }
        ui.practice.openNoteEditor[q.id] = false;
        ui.audit.openNoteEditor[q.id] = false;
        savePersistedState(userState);
        showToast("Đã lưu ghi chú tự kiểm nghiệm cá nhân.");
        renderApp();
        return;
      }

      case "audit-blind-pick-mcq":
        if (!q) return;
        ui.audit.blindMcqChoice[q.id] = Number(btn.getAttribute("data-orig-idx"));
        renderApp();
        return;

      case "audit-blind-toggle-tf": {
        if (!q) return;
        var sl = btn.getAttribute("data-label");
        var sv = btn.getAttribute("data-val") === "true";
        if (!ui.audit.blindTfChoice[q.id]) ui.audit.blindTfChoice[q.id] = {};
        ui.audit.blindTfChoice[q.id][sl] = sv;
        renderApp();
        return;
      }

      case "audit-blind-reveal":
        if (!q) return;
        ui.audit.blindRevealed[q.id] = true;
        renderApp();
        return;

      case "audit-load-more":
        ui.audit.pageLimit += 40;
        renderApp();
        return;

      case "practice-audit-filtered": {
        var normQ = normalizeSearchText(ui.audit.query);
        var af = ui.audit;
        var ids = catalog.questions
          .filter(function (item) {
            var pa = userState.personalAudit[item.id];
            var hasPersonal = Boolean(pa && (pa.status || (pa.note && pa.note.trim())));
            if (af.filterMode === "all_findings" && item.audit.status === "verified" && !item.hasRefDiscrepancy) return false;
            if (af.filterMode === "corrected_key" && item.audit.status !== "corrected_key" && !item.hasRefDiscrepancy) return false;
            if (af.filterMode === "flawed_question" && item.audit.status !== "flawed_question") return false;
            if (af.filterMode === "personal" && !hasPersonal) return false;
            if (af.subjectId !== "all" && item.subjectId !== af.subjectId) return false;
            if (af.topicId !== "all" && item.topicId !== af.topicId) return false;
            if (normQ && item.searchBlob.indexOf(normQ) === -1) return false;
            return true;
          })
          .map(function (item) { return item.id; });
        startPracticeWithConfig({}, ids, "Bộ câu hỏi Tự kiểm nghiệm (" + ids.length + " câu)");
        return;
      }

      case "open-single-in-practice": {
        if (!q) return;
        var sibList = catalog.getPassageSiblings(q);
        var queueIds = sibList.length > 1
          ? sibList.map(function (s) { return s.id; })
          : [q.id];
        startPracticeWithConfig(
          { subjectId: q.subjectId, topicId: q.topicId },
          queueIds,
          q.numberLabel + " — " + q.topicTitle
        );
        ui.practice.currentIndex = Math.max(0, queueIds.indexOf(q.id));
        renderApp();
        return;
      }

      case "search-pick-question":
        closeSearchModal();
        if (q) {
          var sSibs = catalog.getPassageSiblings(q);
          var sIds = sSibs.length > 1 ? sSibs.map(function (s) { return s.id; }) : [q.id];
          startPracticeWithConfig({ subjectId: q.subjectId, topicId: q.topicId }, sIds, "Kết quả tìm kiếm: " + q.numberLabel);
          ui.practice.currentIndex = Math.max(0, sIds.indexOf(q.id));
          renderApp();
        }
        return;

      /* ---- Exam Actions ---- */
      case "start-exam-preset": {
        var preset = btn.getAttribute("data-preset") || "su12-thpt2025";
        startExamFromPaper(generateExamPaper(preset));
        return;
      }

      case "start-custom-exam": {
        if (typeof document !== "undefined") {
          var sEl = document.getElementById("customExamSubject");
          var mEl = document.getElementById("customExamMcq");
          var tEl = document.getElementById("customExamTf");
          var minEl = document.getElementById("customExamMin");
          ui.exam.customConfig = {
            subjectId: sEl ? sEl.value : "su12",
            mcqCount: mEl ? Number(mEl.value) : 24,
            tfCount: tEl ? Number(tEl.value) : 4,
            minutes: minEl ? Number(minEl.value) : 50
          };
        }
        startExamFromPaper(generateExamPaper("custom", ui.exam.customConfig));
        return;
      }

      case "exam-jump-index":
        ui.exam.currentIndex = Number(btn.getAttribute("data-index")) || 0;
        renderApp();
        return;

      case "exam-jump-qid": {
        var eIdx = ui.exam.allIds.indexOf(qid);
        if (eIdx !== -1) {
          ui.exam.currentIndex = eIdx;
          renderApp();
        }
        return;
      }

      case "exam-pick-mcq":
        if (!q || ui.exam.status !== "active") return;
        ui.exam.mcqAnswers[q.id] = Number(btn.getAttribute("data-orig-idx"));
        renderApp();
        return;

      case "exam-toggle-tf": {
        if (!q || ui.exam.status !== "active") return;
        var elbl = btn.getAttribute("data-label");
        var evalBool = btn.getAttribute("data-val") === "true";
        if (!ui.exam.tfAnswers[q.id]) ui.exam.tfAnswers[q.id] = {};
        ui.exam.tfAnswers[q.id][elbl] = evalBool;
        renderApp();
        return;
      }

      case "exam-toggle-flag":
        if (!q || ui.exam.status !== "active") return;
        ui.exam.flagged[q.id] = !ui.exam.flagged[q.id];
        renderApp();
        return;

      case "exam-prev":
        if (ui.exam.currentIndex > 0) {
          ui.exam.currentIndex -= 1;
          renderApp();
        }
        return;

      case "exam-next":
        if (ui.exam.currentIndex < ui.exam.allIds.length - 1) {
          ui.exam.currentIndex += 1;
          renderApp();
        }
        return;

      case "exam-request-submit": {
        var unansweredMcq = 0;
        var incompleteTf = 0;
        var flaggedCnt = 0;
        ui.exam.allIds.forEach(function (id) {
          var iq = catalog.questionsById[id];
          if (!iq) return;
          if (ui.exam.flagged[id]) flaggedCnt++;
          if (iq.format === "mcq") {
            if (typeof ui.exam.mcqAnswers[id] !== "number") unansweredMcq++;
          } else {
            if (!scoreTrueFalseQuestion(iq, ui.exam.tfAnswers[id]).allAnswered) incompleteTf++;
          }
        });

        var msgHtml =
          "<p>Bạn chuẩn bị nộp đề <strong>" + escapeHtml(ui.exam.title) + "</strong> (còn <strong>" +
          formatDuration(ui.exam.remainingSeconds) + "</strong>).</p>" +
          "<ul>" +
            "<li>Câu Trắc nghiệm A–D chưa chọn: <strong>" + unansweredMcq + " câu</strong></li>" +
            (ui.exam.tfIds.length > 0
              ? "<li>Câu Đúng/Sai chưa chọn đủ 4 mệnh đề: <strong>" + incompleteTf + " câu</strong></li>"
              : "") +
            "<li>Câu đang đặt cờ xem lại ⚑: <strong>" + flaggedCnt + " câu</strong></li>" +
          "</ul>" +
          "<p>Xác nhận nộp bài và chấm điểm theo chuẩn THPT 2025?</p>";

        openConfirmModal("Nộp bài & Chấm điểm", msgHtml, "Nộp bài ngay", function () {
          finalizeExamSubmission();
        });
        return;
      }

      case "exam-abort":
        openConfirmModal(
          "Thoát đề thi thử?",
          "<p>Tiến độ làm đề thi hiện tại sẽ bị hủy và không lưu vào lịch sử điểm. Bạn có chắc muốn thoát?</p>",
          "Thoát đề thi",
          function () {
            stopExamTimer();
            ui.exam.status = "lobby";
            renderApp();
          }
        );
        return;

      case "exam-back-lobby":
        stopExamTimer();
        ui.exam.status = "lobby";
        renderApp();
        return;

      case "exam-review-filter":
        ui.exam.reviewFilter = btn.getAttribute("data-filter") || "all";
        renderApp();
        return;

      /* ---- Mistake Bank & Progress Backup Actions ---- */
      case "mistakes-switch-tab":
        ui.mistakesView.tab = btn.getAttribute("data-tab") || "mistakes";
        renderApp();
        return;

      case "remove-mistake":
        if (q && userState.mistakes[q.id]) {
          delete userState.mistakes[q.id];
          savePersistedState(userState);
          showToast("Đã xoá " + q.numberLabel + " khỏi Ngân hàng câu sai.");
          renderApp();
        }
        return;

      case "practice-mistake-tab": {
        var uaNow = computeUserAnalytics();
        var mv = ui.mistakesView;
        var rawList = mv.tab === "mistakes"
          ? uaNow.activeMistakeIds
          : (mv.tab === "bookmarks" ? uaNow.bookmarkIds : uaNow.personalAuditIds);
        var filteredIds = rawList.filter(function (id) {
          var item = catalog.questionsById[id];
          return item && (mv.subjectId === "all" || item.subjectId === mv.subjectId);
        });
        if (filteredIds.length > 0) {
          startPracticeWithConfig({}, filteredIds, "Ôn tập danh sách đã lưu (" + filteredIds.length + " câu)");
        }
        return;
      }

      case "export-progress": {
        if (typeof document === "undefined") return;
        var payload = JSON.stringify(userState, null, 2);
        var blob = new Blob([payload], { type: "application/json" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = "on-thi-hk1-12-progress-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast("Đã xuất file JSON sao lưu tiến độ.");
        return;
      }

      case "trigger-import-progress": {
        if (typeof document === "undefined") return;
        var fileInp = document.getElementById("importProgressInput");
        if (fileInp) fileInp.click();
        return;
      }

      case "confirm-reset-progress":
        openConfirmModal(
          "Đặt lại toàn bộ tiến độ học tập?",
          "<p>Thao tác này sẽ xoá lịch sử câu đã làm, ngân hàng câu sai, dấu ★, ghi chú cá nhân và lịch sử thi thử trên trình duyệt này.</p>",
          "Xoá & Đặt lại",
          function () {
            var currentTheme = userState.theme;
            userState = createDefaultState();
            userState.theme = currentTheme;
            savePersistedState(userState);
            rebuildPracticeQueue(true);
            renderApp();
            showToast("Đã đặt lại toàn bộ tiến độ học tập.");
          }
        );
        return;

      case "close-confirm-modal":
        closeConfirmModal();
        return;

      case "accept-confirm-modal": {
        var cb = activeConfirmCallback;
        closeConfirmModal();
        if (typeof cb === "function") cb();
        return;
      }
    }
  }

  function bindBrowserEvents() {
    if (typeof document === "undefined") return;

    applyTheme(userState.theme);

    // Brand link
    var brandLink = document.getElementById("brandHomeLink");
    if (brandLink) {
      brandLink.addEventListener("click", function (e) {
        e.preventDefault();
        navigateTo("dashboard");
      });
    }

    // Main topbar navigation
    var mainNav = document.getElementById("mainNav");
    if (mainNav) {
      mainNav.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-view]");
        if (!btn) return;
        navigateTo(btn.getAttribute("data-view"));
      });
    }

    // Theme toggle
    var themeBtn = document.getElementById("themeToggleBtn");
    if (themeBtn) {
      themeBtn.addEventListener("click", function () {
        applyTheme(userState.theme === "dark" ? "light" : "dark");
      });
    }

    // Search trigger & modal controls
    var openSearchBtn = document.getElementById("openSearchBtn");
    if (openSearchBtn) {
      openSearchBtn.addEventListener("click", function () {
        openSearchModal();
      });
    }
    var closeSearchBtn = document.getElementById("closeSearchBtn");
    if (closeSearchBtn) {
      closeSearchBtn.addEventListener("click", closeSearchModal);
    }
    var searchModal = document.getElementById("searchModal");
    if (searchModal) {
      searchModal.addEventListener("click", function (e) {
        if (e.target === searchModal) closeSearchModal();
      });
    }
    var searchInput = document.getElementById("globalSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", function (e) {
        ui.search.query = e.target.value || "";
        renderSearchResults();
      });
    }
    var searchFilters = document.getElementById("searchModalFilters");
    if (searchFilters) {
      searchFilters.addEventListener("click", function (e) {
        var chip = e.target.closest("[data-search-subj]");
        if (!chip) return;
        ui.search.subjectFilter = chip.getAttribute("data-search-subj") || "all";
        var chips = searchFilters.querySelectorAll("[data-search-subj]");
        for (var i = 0; i < chips.length; i++) {
          chips[i].classList.toggle("is-active", chips[i] === chip);
        }
        renderSearchResults();
      });
    }

    // Confirm modal close button & backdrop
    var closeConfirmBtn = document.getElementById("closeConfirmModalBtn");
    if (closeConfirmBtn) {
      closeConfirmBtn.addEventListener("click", closeConfirmModal);
    }
    var confirmModal = document.getElementById("confirmModal");
    if (confirmModal) {
      confirmModal.addEventListener("click", function (e) {
        if (e.target === confirmModal) closeConfirmModal();
      });
    }

    // JSON Progress Restore input
    var importInp = document.getElementById("importProgressInput");
    if (importInp) {
      importInp.addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(String(reader.result || "{}"));
            if (!parsed || typeof parsed !== "object") throw new Error("Invalid JSON");
            userState.records = parsed.records && typeof parsed.records === "object" ? parsed.records : {};
            userState.mistakes = parsed.mistakes && typeof parsed.mistakes === "object" ? parsed.mistakes : {};
            userState.bookmarks = parsed.bookmarks && typeof parsed.bookmarks === "object" ? parsed.bookmarks : {};
            userState.personalAudit = parsed.personalAudit && typeof parsed.personalAudit === "object" ? parsed.personalAudit : {};
            userState.examHistory = Array.isArray(parsed.examHistory) ? parsed.examHistory.slice(0, 30) : [];
            if (parsed.theme === "dark" || parsed.theme === "light") {
              applyTheme(parsed.theme);
            }
            savePersistedState(userState);
            renderApp();
            showToast("Đã khôi phục tiến độ học tập thành công!");
          } catch (_) {
            showToast("File JSON không hợp lệ, vui lòng kiểm tra lại.");
          }
          importInp.value = "";
        };
        reader.readAsText(file);
      });
    }

    // Delegated clicks across body
    document.body.addEventListener("click", function (e) {
      var actionEl = e.target.closest("[data-action]");
      if (!actionEl) return;
      if (actionEl.tagName === "A") e.preventDefault();
      handleActionClick(actionEl.getAttribute("data-action"), actionEl);
    });

    // Delegated select / checkbox filter changes
    document.body.addEventListener("change", function (e) {
      var sel = e.target.closest("[data-filter-change]");
      if (sel) {
        var kind = sel.getAttribute("data-filter-change");
        var val = sel.value;
        if (kind === "practice-subject") {
          ui.practice.filters.subjectId = val;
          ui.practice.filters.partId = "all";
          ui.practice.filters.topicId = "all";
          ui.practice.customQueueIds = null;
          rebuildPracticeQueue(true);
        } else if (kind === "practice-part") {
          ui.practice.filters.partId = val;
          ui.practice.filters.topicId = "all";
          ui.practice.customQueueIds = null;
          rebuildPracticeQueue(true);
        } else if (kind === "practice-topic") {
          ui.practice.filters.topicId = val;
          ui.practice.customQueueIds = null;
          rebuildPracticeQueue(true);
        } else if (kind === "practice-format") {
          ui.practice.filters.format = val;
          ui.practice.customQueueIds = null;
          rebuildPracticeQueue(true);
        } else if (kind === "practice-status") {
          ui.practice.filters.status = val;
          ui.practice.customQueueIds = null;
          rebuildPracticeQueue(true);
        } else if (kind === "practice-limit") {
          ui.practice.filters.limit = Number(val) || 0;
          ui.practice.customQueueIds = null;
          rebuildPracticeQueue(true);
        } else if (kind === "audit-mode") {
          ui.audit.filterMode = val;
          ui.audit.pageLimit = 40;
        } else if (kind === "audit-subject") {
          ui.audit.subjectId = val;
          ui.audit.topicId = "all";
          ui.audit.pageLimit = 40;
        } else if (kind === "audit-topic") {
          ui.audit.topicId = val;
          ui.audit.pageLimit = 40;
        } else if (kind === "topics-subject") {
          ui.topicsView.subjectId = val;
          ui.topicsView.partId = "all";
        } else if (kind === "topics-part") {
          ui.topicsView.partId = val;
        } else if (kind === "mistakes-subject") {
          ui.mistakesView.subjectId = val;
        }
        renderApp();
        return;
      }

      var tog = e.target.closest("[data-toggle-change]");
      if (tog) {
        var tKind = tog.getAttribute("data-toggle-change");
        var checked = Boolean(tog.checked);
        if (tKind === "practice-shuffle-q") {
          ui.practice.filters.shuffleQuestions = checked;
          rebuildPracticeQueue(true);
        } else if (tKind === "practice-shuffle-opt") {
          ui.practice.filters.shuffleOptions = checked;
          ui.practice.optionPerms = {};
          rebuildPracticeQueue(false);
        } else if (tKind === "audit-blind-mode") {
          ui.audit.blindMode = checked;
          ui.audit.blindRevealed = {};
          ui.audit.blindMcqChoice = {};
          ui.audit.blindTfChoice = {};
        }
        renderApp();
      }
    });

    // Global Keyboard Shortcuts (Cmd/Ctrl+K, Esc, Practice A-D / 1-4 / Arrows)
    document.addEventListener("keydown", function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (ui.search.isOpen) closeSearchModal();
        else openSearchModal();
        return;
      }

      if (e.key === "Escape") {
        if (ui.search.isOpen) {
          closeSearchModal();
          return;
        }
        var cModal = document.getElementById("confirmModal");
        if (cModal && !cModal.hidden) {
          closeConfirmModal();
          return;
        }
      }

      // Skip question shortcuts if typing in an input/textarea/select or modal is open
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ui.search.isOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (ui.view === "practice" && ui.practice.queue.length > 0) {
        var curQid = ui.practice.queue[ui.practice.currentIndex];
        var curQ = catalog.questionsById[curQid];
        if (!curQ) return;

        if (e.key === "ArrowLeft" && ui.practice.currentIndex > 0) {
          e.preventDefault();
          ui.practice.currentIndex -= 1;
          renderApp();
          return;
        }
        if (e.key === "ArrowRight" && ui.practice.currentIndex < ui.practice.queue.length - 1) {
          e.preventDefault();
          ui.practice.currentIndex += 1;
          renderApp();
          return;
        }
        if (e.key.toLowerCase() === "b") {
          e.preventDefault();
          if (userState.bookmarks[curQ.id]) delete userState.bookmarks[curQ.id];
          else userState.bookmarks[curQ.id] = true;
          savePersistedState(userState);
          renderApp();
          return;
        }

        if (!ui.practice.graded[curQ.id]) {
          var upper = e.key.toUpperCase();
          if (curQ.format === "mcq") {
            var dSlot = ["A", "B", "C", "D"].indexOf(upper);
            if (dSlot === -1) dSlot = ["1", "2", "3", "4"].indexOf(upper);
            if (dSlot !== -1) {
              e.preventDefault();
              var perm = ui.practice.optionPerms[curQ.id] || [0, 1, 2, 3];
              var origChoice = perm[dSlot];
              ui.practice.mcqAnswers[curQ.id] = origChoice;
              ui.practice.graded[curQ.id] = true;
              var ok = origChoice === curQ.answerIndex;
              recordQuestionAttempt(curQ, ok ? 0.25 : 0, 0.25, ok);
              renderApp();
            }
          } else {
            var sSlot = ["1", "2", "3", "4"].indexOf(upper);
            if (sSlot !== -1 && curQ.statements[sSlot]) {
              e.preventDefault();
              var sLbl = curQ.statements[sSlot].label;
              if (!ui.practice.tfDrafts[curQ.id]) ui.practice.tfDrafts[curQ.id] = {};
              var curVal = ui.practice.tfDrafts[curQ.id][sLbl];
              ui.practice.tfDrafts[curQ.id][sLbl] = curVal === true ? false : true;
              renderApp();
            } else if (e.key === "Enter") {
              e.preventDefault();
              var tfSc = scoreTrueFalseQuestion(curQ, ui.practice.tfDrafts[curQ.id]);
              ui.practice.graded[curQ.id] = true;
              recordQuestionAttempt(curQ, tfSc.points, 1.0, tfSc.isPerfect);
              renderApp();
            }
          }
        }
      }
    });

    rebuildPracticeQueue(true);
    renderApp();
  }

  /* ------------------------------------------------------------------------
     10. Public API (window.HK1App) for Unit Testing & Browser E2E Inspection
     ------------------------------------------------------------------------ */

  var publicApi = {
    STORAGE_KEY: STORAGE_KEY,
    TF_PROGRESSIVE_POINTS: TF_PROGRESSIVE_POINTS.slice(),
    escapeHtml: escapeHtml,
    normalizeSearchText: normalizeSearchText,
    cleanMcqOptions: cleanMcqOptions,
    formatRichText: formatRichText,
    scoreTrueFalseQuestion: scoreTrueFalseQuestion,
    buildShuffledMcq: buildShuffledMcq,
    buildCatalog: buildCatalog,
    reloadCatalog: function (customData) {
      catalog = buildCatalog(customData || (typeof window !== "undefined" ? window.HK1_DATA : []));
      rebuildPracticeQueue(true);
      renderApp();
      return catalog;
    },
    getCatalog: function () { return catalog; },
    getState: function () { return userState; },
    getUiState: function () { return ui; },
    navigate: navigateTo,
    startPractice: startPracticeWithConfig,
    generateExamPaper: generateExamPaper,
    startExamPreset: function (presetId) {
      return startExamFromPaper(generateExamPaper(presetId));
    },
    submitActiveExam: finalizeExamSubmission,
    openSearch: openSearchModal,
    closeSearch: closeSearchModal,
    recordQuestionAttempt: recordQuestionAttempt
  };

  if (typeof window !== "undefined") {
    window.HK1App = publicApi;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.HK1App = publicApi;
  }

  if (typeof document !== "undefined" && document.getElementById("appMain")) {
    bindBrowserEvents();
  }
})();
