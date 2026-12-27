-- 1) Stop selling rewards whose feature is not built yet (existing purchases are kept).
update public.reward_catalog set enabled = false
where item_key in ('custom_story_stickers','extra_saved_collections','advanced_creator_analytics',
  'creator_portfolio','advanced_content_insights','fan_club_creation','advanced_marketplace_tools',
  'ai_creator_tools','premium_creator_studio','advanced_community_tools','exclusive_creator_features',
  'premium_marketplace_benefits','chat_theme','reaction_pack');

-- 2) Start selling the visual rewards that now work.
update public.reward_catalog set enabled = true
where item_key in ('animated_border','neon_username','profile_decoration','profile_banner');
