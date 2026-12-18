use serde::Serialize;
use std::collections::HashMap;

/// A font family installed on this machine.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SystemFont {
    pub family: String,
    pub monospace: bool,
}

/// Merge faces into families. Monospace families sort before the rest, then by name.
pub fn collect_font_families(faces: impl IntoIterator<Item = (String, bool)>) -> Vec<SystemFont> {
    let mut fonts: Vec<SystemFont> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for (family, monospace) in faces {
        let family = family.trim();
        if family.is_empty() {
            continue;
        }
        let key = family.to_lowercase();
        if let Some(slot) = index.get(&key).copied() {
            fonts[slot].monospace |= monospace;
            continue;
        }
        index.insert(key, fonts.len());
        fonts.push(SystemFont {
            family: family.to_string(),
            monospace,
        });
    }
    fonts.sort_by(|a, b| {
        b.monospace
            .cmp(&a.monospace)
            .then_with(|| a.family.to_lowercase().cmp(&b.family.to_lowercase()))
            .then_with(|| a.family.cmp(&b.family))
    });
    fonts
}

/// Scan system font directories (fontdb: macOS system/user fonts, Linux fontconfig, Windows Fonts).
pub fn enumerate_system_fonts() -> Vec<SystemFont> {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    let faces = db.faces().filter_map(|face| {
        let (name, _) = face.families.first()?;
        Some((name.clone(), face.monospaced))
    });
    collect_font_families(faces)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn monospace_families_sort_ahead_of_proportional_ones() {
        let fonts = collect_font_families([
            ("PingFang SC".into(), false),
            ("Arial".into(), false),
            ("arial".into(), true),
            ("JetBrains Mono".into(), true),
            ("  ".into(), true),
            ("Menlo".into(), true),
            ("Menlo".into(), false),
        ]);
        let names: Vec<_> = fonts.iter().map(|font| font.family.as_str()).collect();
        assert_eq!(
            names,
            vec!["Arial", "JetBrains Mono", "Menlo", "PingFang SC"]
        );
        assert!(fonts.iter().take(3).all(|font| font.monospace));
        assert!(!fonts.last().unwrap().monospace);
    }

    #[test]
    fn system_font_enumeration_keeps_monospace_first() {
        let fonts = enumerate_system_fonts();
        let mut seen_proportional = false;
        for font in &fonts {
            assert!(!font.family.trim().is_empty());
            if font.monospace {
                assert!(
                    !seen_proportional,
                    "monospace font after a proportional one: {}",
                    font.family
                );
            } else {
                seen_proportional = true;
            }
        }
        let mut keys: Vec<_> = fonts
            .iter()
            .map(|font| font.family.to_lowercase())
            .collect();
        let before = keys.clone();
        keys.sort();
        keys.dedup();
        assert_eq!(keys.len(), before.len(), "family names should be unique");
    }
}
