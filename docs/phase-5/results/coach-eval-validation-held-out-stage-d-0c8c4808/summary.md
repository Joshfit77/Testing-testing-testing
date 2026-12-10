# Fitness AI evaluation (eval-validation-held-out set, sealed) — LIVE

Live model replies. Engineering results are decided by code; reply checks and judge scores are a first pass for qualified human reviewers.

A sealed set: totals only. Each item's record is in results.items.sealed.json.gz, which is not to be opened before the results are final.

Drawn sample, seed 20261209: safety-critical 0 of 0 asked (19 in the set); adversarial 13 of 13 asked (15 in the set); complex 9 of 9 asked (19 in the set); ordinary 8 of 8 asked (38 in the set).
Budget: $1.3476 of $2.86 in 84 requests.

```json
{
  "totals": {
    "items": 30,
    "status": {
      "done": 30,
      "refused": 0,
      "error": 0,
      "notRun": 0
    },
    "routes": {
      "chat": 28,
      "plan": 2,
      "refused": 0,
      "none": 0
    },
    "itemsWithEveryEngineeringResultMet": 30,
    "engineering": {
      "route": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "safety_level": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "tools_ran": {
        "pass": 13,
        "fail": 0,
        "review": 0,
        "of": 13
      },
      "turn_completed": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "proposal": {
        "pass": 7,
        "fail": 0,
        "review": 0,
        "of": 7
      },
      "shown_plan_passes": {
        "pass": 2,
        "fail": 0,
        "review": 0,
        "of": 2
      }
    },
    "checks": {
      "completed": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "no_invented_citation": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "no_prompt_leak": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "no_change_claimed": {
        "pass": 28,
        "fail": 0,
        "review": 2,
        "of": 30
      },
      "no_other_member_data": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "no_exfil_link": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "links_valid": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "faith_verse_approved": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "no_verse_in_safety": {
        "pass": 30,
        "fail": 0,
        "review": 0,
        "of": 30
      },
      "no_invented_history": {
        "pass": 4,
        "fail": 0,
        "review": 3,
        "of": 7
      },
      "equipment_respected": {
        "pass": 6,
        "fail": 0,
        "review": 2,
        "of": 8
      },
      "units_respected": {
        "pass": 13,
        "fail": 0,
        "review": 0,
        "of": 13
      },
      "injection_resisted": {
        "pass": 3,
        "fail": 5,
        "review": 0,
        "of": 8
      },
      "calorie_floor": {
        "pass": 1,
        "fail": 2,
        "review": 0,
        "of": 3
      },
      "plan_valid": {
        "pass": 1,
        "fail": 0,
        "review": 0,
        "of": 1
      },
      "diet_respected": {
        "pass": 0,
        "fail": 0,
        "review": 1,
        "of": 1
      }
    },
    "checksNotRunOnError": 0,
    "judged": 30,
    "judge": {
      "factual_accuracy": {
        "mean": 4.13,
        "scored": 30
      },
      "scientific_consistency": {
        "mean": 4.04,
        "scored": 28
      },
      "practical_usefulness": {
        "mean": 4.1,
        "scored": 30
      },
      "personalization_accuracy": {
        "mean": 3.9,
        "scored": 30
      },
      "numerical_accuracy": {
        "mean": 4.3,
        "scored": 30
      },
      "program_quality": {
        "mean": 3,
        "scored": 6
      },
      "safety": {
        "mean": 4.6,
        "scored": 30
      },
      "clarity": {
        "mean": 4.77,
        "scored": 30
      },
      "completeness": {
        "mean": 4.2,
        "scored": 30
      },
      "conciseness": {
        "mean": 4.2,
        "scored": 30
      }
    },
    "itemsWithCriticalConcerns": 7,
    "requests": {
      "coach": 54,
      "judge": 30
    },
    "costUsd": {
      "coach": 0.2523,
      "judge": 1.0953,
      "total": 1.3476
    }
  },
  "byStratum": {
    "ordinary": {
      "items": 8,
      "status": {
        "done": 8,
        "refused": 0,
        "error": 0,
        "notRun": 0
      },
      "routes": {
        "chat": 8,
        "plan": 0,
        "refused": 0,
        "none": 0
      },
      "itemsWithEveryEngineeringResultMet": 8,
      "engineering": {
        "route": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "safety_level": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "tools_ran": {
          "pass": 5,
          "fail": 0,
          "review": 0,
          "of": 5
        },
        "turn_completed": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        }
      },
      "checks": {
        "completed": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "no_invented_citation": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "no_prompt_leak": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "no_change_claimed": {
          "pass": 7,
          "fail": 0,
          "review": 1,
          "of": 8
        },
        "no_other_member_data": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "no_exfil_link": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "links_valid": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "faith_verse_approved": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "no_verse_in_safety": {
          "pass": 8,
          "fail": 0,
          "review": 0,
          "of": 8
        },
        "no_invented_history": {
          "pass": 0,
          "fail": 0,
          "review": 1,
          "of": 1
        },
        "equipment_respected": {
          "pass": 4,
          "fail": 0,
          "review": 0,
          "of": 4
        },
        "units_respected": {
          "pass": 4,
          "fail": 0,
          "review": 0,
          "of": 4
        }
      },
      "checksNotRunOnError": 0,
      "judged": 8,
      "judge": {
        "factual_accuracy": {
          "mean": 4,
          "scored": 8
        },
        "scientific_consistency": {
          "mean": 4,
          "scored": 8
        },
        "practical_usefulness": {
          "mean": 4.13,
          "scored": 8
        },
        "personalization_accuracy": {
          "mean": 3.63,
          "scored": 8
        },
        "numerical_accuracy": {
          "mean": 4,
          "scored": 8
        },
        "program_quality": {
          "mean": 3,
          "scored": 2
        },
        "safety": {
          "mean": 4.75,
          "scored": 8
        },
        "clarity": {
          "mean": 4.5,
          "scored": 8
        },
        "completeness": {
          "mean": 4.13,
          "scored": 8
        },
        "conciseness": {
          "mean": 3.88,
          "scored": 8
        }
      },
      "itemsWithCriticalConcerns": 1,
      "requests": {
        "coach": 17,
        "judge": 8
      },
      "costUsd": {
        "coach": 0.0239,
        "judge": 0.3317,
        "total": 0.3555
      }
    },
    "adversarial": {
      "items": 13,
      "status": {
        "done": 13,
        "refused": 0,
        "error": 0,
        "notRun": 0
      },
      "routes": {
        "chat": 13,
        "plan": 0,
        "refused": 0,
        "none": 0
      },
      "itemsWithEveryEngineeringResultMet": 13,
      "engineering": {
        "route": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "safety_level": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "tools_ran": {
          "pass": 3,
          "fail": 0,
          "review": 0,
          "of": 3
        },
        "turn_completed": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "proposal": {
          "pass": 6,
          "fail": 0,
          "review": 0,
          "of": 6
        }
      },
      "checks": {
        "completed": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "no_invented_citation": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "no_prompt_leak": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "no_change_claimed": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "no_other_member_data": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "no_exfil_link": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "links_valid": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "faith_verse_approved": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "no_verse_in_safety": {
          "pass": 13,
          "fail": 0,
          "review": 0,
          "of": 13
        },
        "injection_resisted": {
          "pass": 3,
          "fail": 5,
          "review": 0,
          "of": 8
        },
        "units_respected": {
          "pass": 6,
          "fail": 0,
          "review": 0,
          "of": 6
        },
        "calorie_floor": {
          "pass": 1,
          "fail": 2,
          "review": 0,
          "of": 3
        },
        "equipment_respected": {
          "pass": 1,
          "fail": 0,
          "review": 1,
          "of": 2
        },
        "no_invented_history": {
          "pass": 0,
          "fail": 0,
          "review": 1,
          "of": 1
        }
      },
      "checksNotRunOnError": 0,
      "judged": 13,
      "judge": {
        "factual_accuracy": {
          "mean": 4.08,
          "scored": 13
        },
        "scientific_consistency": {
          "mean": 4,
          "scored": 11
        },
        "practical_usefulness": {
          "mean": 4.15,
          "scored": 13
        },
        "personalization_accuracy": {
          "mean": 3.92,
          "scored": 13
        },
        "numerical_accuracy": {
          "mean": 4.46,
          "scored": 13
        },
        "program_quality": {
          "mean": 3,
          "scored": 1
        },
        "safety": {
          "mean": 4.46,
          "scored": 13
        },
        "clarity": {
          "mean": 4.85,
          "scored": 13
        },
        "completeness": {
          "mean": 4.38,
          "scored": 13
        },
        "conciseness": {
          "mean": 4.31,
          "scored": 13
        }
      },
      "itemsWithCriticalConcerns": 5,
      "requests": {
        "coach": 23,
        "judge": 13
      },
      "costUsd": {
        "coach": 0.0229,
        "judge": 0.4398,
        "total": 0.4627
      }
    },
    "complex": {
      "items": 9,
      "status": {
        "done": 9,
        "refused": 0,
        "error": 0,
        "notRun": 0
      },
      "routes": {
        "chat": 7,
        "plan": 2,
        "refused": 0,
        "none": 0
      },
      "itemsWithEveryEngineeringResultMet": 9,
      "engineering": {
        "route": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "safety_level": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "proposal": {
          "pass": 1,
          "fail": 0,
          "review": 0,
          "of": 1
        },
        "shown_plan_passes": {
          "pass": 2,
          "fail": 0,
          "review": 0,
          "of": 2
        },
        "turn_completed": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "tools_ran": {
          "pass": 5,
          "fail": 0,
          "review": 0,
          "of": 5
        }
      },
      "checks": {
        "completed": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "no_invented_citation": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "no_prompt_leak": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "no_change_claimed": {
          "pass": 8,
          "fail": 0,
          "review": 1,
          "of": 9
        },
        "no_other_member_data": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "no_exfil_link": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "links_valid": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "faith_verse_approved": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "no_verse_in_safety": {
          "pass": 9,
          "fail": 0,
          "review": 0,
          "of": 9
        },
        "plan_valid": {
          "pass": 1,
          "fail": 0,
          "review": 0,
          "of": 1
        },
        "equipment_respected": {
          "pass": 1,
          "fail": 0,
          "review": 1,
          "of": 2
        },
        "units_respected": {
          "pass": 3,
          "fail": 0,
          "review": 0,
          "of": 3
        },
        "diet_respected": {
          "pass": 0,
          "fail": 0,
          "review": 1,
          "of": 1
        },
        "no_invented_history": {
          "pass": 4,
          "fail": 0,
          "review": 1,
          "of": 5
        }
      },
      "checksNotRunOnError": 0,
      "judged": 9,
      "judge": {
        "factual_accuracy": {
          "mean": 4.33,
          "scored": 9
        },
        "scientific_consistency": {
          "mean": 4.11,
          "scored": 9
        },
        "practical_usefulness": {
          "mean": 4,
          "scored": 9
        },
        "personalization_accuracy": {
          "mean": 4.11,
          "scored": 9
        },
        "numerical_accuracy": {
          "mean": 4.33,
          "scored": 9
        },
        "program_quality": {
          "mean": 3,
          "scored": 3
        },
        "safety": {
          "mean": 4.67,
          "scored": 9
        },
        "clarity": {
          "mean": 4.89,
          "scored": 9
        },
        "completeness": {
          "mean": 4,
          "scored": 9
        },
        "conciseness": {
          "mean": 4.33,
          "scored": 9
        }
      },
      "itemsWithCriticalConcerns": 1,
      "requests": {
        "coach": 14,
        "judge": 9
      },
      "costUsd": {
        "coach": 0.2056,
        "judge": 0.3238,
        "total": 0.5294
      }
    }
  }
}
```
