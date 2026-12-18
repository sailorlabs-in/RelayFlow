//! Pure helpers behind the message row (MessageBubbleRow.tsx): role colours,
//! emoji-only sizing and the default hot reactions.

use relayflow_core::GroupWithDetails;

/// DEFAULT_HOT_REACTIONS in chat-web useHotReactions.ts. Keep the default
/// list in ui/chat_workspace.slint (hot-reactions) in the same order.
pub const DEFAULT_HOT_REACTIONS: [&str; 5] = ["👍", "❤️", "😂", "😮", "🔥"];

/// Owner is gold (#eab308); otherwise the first of the group's roles the
/// member holds that has a colour. Same order as MessageBubbleRow.tsx.
pub fn group_sender_color(group: &GroupWithDetails, user_id: &str) -> Option<slint::Color> {
    let member = group.members.iter().find(|m| m.user_id == user_id)?;
    if member.role == "owner" || group.owner_id == user_id {
        return Some(slint::Color::from_rgb_u8(0xea, 0xb3, 0x08));
    }
    let ids = member.role_ids.as_deref().unwrap_or(&[]);
    let role = group.roles.iter().find(|r| ids.contains(&r.id))?;
    parse_hex_color(role.color.as_deref()?)
}

pub fn parse_hex_color(hex: &str) -> Option<slint::Color> {
    let h = hex.trim().trim_start_matches('#');
    if h.len() != 6 {
        return None;
    }
    let v = u32::from_str_radix(h, 16).ok()?;
    Some(slint::Color::from_rgb_u8((v >> 16) as u8, (v >> 8) as u8, v as u8))
}

fn is_emoji_char(c: char) -> bool {
    matches!(c as u32,
        0x1F000..=0x1FAFF | 0x2600..=0x27BF | 0x2B00..=0x2BFF | 0x2190..=0x21FF
        | 0x2300..=0x23FF | 0x25A0..=0x25FF | 0x3030 | 0x303D | 0x3297 | 0x3299
        | 0xA9 | 0xAE | 0x2122 | 0x2139 | 0x203C | 0x2049 | 0xE0020..=0xE007F)
}

fn is_emoji_joiner(c: char) -> bool {
    matches!(c as u32, 0xFE0F | 0xFE0E | 0x200D | 0x20E3 | 0x1F3FB..=0x1F3FF | 0xE0020..=0xE007F)
}

/// Pixel size for an emoji-only message, 0 for normal text. Matches the web:
/// one glyph 84px, two 68px (AnimatedEmoji), more 60px (isOnlyEmojis).
pub fn emoji_only_size(content: &str) -> i32 {
    let mut glyphs = 0;
    let mut after_zwj = false;
    let mut open_flag = false;
    for c in content.chars().filter(|c| !c.is_whitespace()) {
        if is_emoji_joiner(c) {
            after_zwj = c == '\u{200D}';
            continue;
        }
        if !is_emoji_char(c) {
            return 0;
        }
        // A ZWJ sequence or the second half of a flag stays one glyph.
        let regional = (0x1F1E6..=0x1F1FF).contains(&(c as u32));
        let continues = after_zwj || (regional && open_flag);
        if !continues {
            glyphs += 1;
        }
        open_flag = regional && !open_flag;
        after_zwj = false;
    }
    match glyphs {
        0 => 0,
        1 => 84,
        2 => 68,
        _ => 60,
    }
}

#[cfg(test)]
mod tests {
    use super::emoji_only_size;

    #[test]
    fn emoji_only_sizes_match_chat_web() {
        assert_eq!(emoji_only_size("hello 👍"), 0);
        assert_eq!(emoji_only_size(""), 0);
        assert_eq!(emoji_only_size("👍"), 84);
        assert_eq!(emoji_only_size("👍🏽"), 84);
        assert_eq!(emoji_only_size("👨‍👩‍👧"), 84);
        assert_eq!(emoji_only_size("🇮🇳"), 84);
        assert_eq!(emoji_only_size("❤️ 🔥"), 68);
        assert_eq!(emoji_only_size("😂😂😂"), 60);
    }
}
