/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { FluxDispatcher, GuildStore, ChannelStore, UserStore, GuildMemberStore } from "@webpack/common";

const GuildActions = findByPropsLazy("createGuild");
const PermissionStore = findByPropsLazy("can", "canEveryone");
const RoleStore = findStoreLazy("getRoles", "getAllRoles");

export default definePlugin({
    name: "ServerCloner",
    description: "Clone Discord servers with maximum available data extraction",
    authors: [Devs.Nobody],
    
    commands: [{
        name: "cloneserver",
        description: "Clone the current server (extracts all accessible data)",
        inputType: 0,
        execute: async (args, ctx) => {
            const guildId = ctx.guild?.id;
            if (!guildId) {
                return { content: "❌ This command must be used in a server!" };
            }

            try {
                await cloneServerMaximal(guildId);
                return { content: "✅ Server cloning initiated! Check console for detailed progress." };
            } catch (error) {
                console.error("Clone error:", error);
                return { content: `❌ Failed to clone server: ${error.message}` };
            }
        }
    }, {
        name: "scanserver",
        description: "Scan server and show what data is accessible",
        inputType: 0,
        execute: async (args, ctx) => {
            const guildId = ctx.guild?.id;
            if (!guildId) {
                return { content: "❌ This command must be used in a server!" };
            }

            const report = await scanServerData(guildId);
            console.log("[ServerCloner] Scan Report:", report);
            return { 
                content: `**Server Scan Complete:**\n` +
                    `📊 Roles: ${report.roles.accessible}/${report.roles.total}\n` +
                    `📁 Channels: ${report.channels.accessible}/${report.channels.total}\n` +
                    `⚙️ Settings: ${report.settings.accessible.join(", ")}\n` +
                    `See console for full details.`
            };
        }
    }],

    start() {
        console.log("[ServerCloner] Advanced extraction plugin loaded");
    },

    stop() {
        console.log("[ServerCloner] Plugin unloaded");
    }
});

async function scanServerData(guildId: string) {
    const guild = GuildStore.getGuild(guildId);
    const channels = ChannelStore.getGuildChannels(guildId);
    const roles = RoleStore.getRoles(guildId);
    
    const report = {
        roles: {
            total: Object.keys(roles).length,
            accessible: Object.keys(roles).length,
            details: Object.values(roles).map((r: any) => ({
                name: r.name,
                id: r.id,
                permissions: r.permissions?.toString() || "unknown"
            }))
        },
        channels: {
            total: Object.keys(channels).length,
            accessible: 0,
            hidden: 0,
            details: []
        },
        settings: {
            accessible: []
        }
    };

    // Check each channel's visibility
    for (const channel of Object.values(channels)) {
        const canView = PermissionStore.can(1024n, channel); // READ_MESSAGES
        if (canView) {
            report.channels.accessible++;
            report.channels.details.push({
                name: channel.name,
                type: channel.type,
                id: channel.id
            });
        } else {
            report.channels.hidden++;
        }
    }

    // Check accessible settings
    if (guild.name) report.settings.accessible.push("name");
    if (guild.icon) report.settings.accessible.push("icon");
    if (guild.verificationLevel !== undefined) report.settings.accessible.push("verification");
    if (guild.defaultMessageNotifications !== undefined) report.settings.accessible.push("notifications");

    return report;
}

async function cloneServerMaximal(sourceGuildId: string) {
    const sourceGuild = GuildStore.getGuild(sourceGuildId);
    if (!sourceGuild) {
        throw new Error("Source guild not found");
    }

    console.log(`[ServerCloner] 🚀 Starting MAXIMAL clone of: ${sourceGuild.name}`);
    console.log(`[ServerCloner] 🔍 Extracting all accessible data...`);

    // Extract all possible data
    const extractedData = await extractAllServerData(sourceGuildId);
    
    console.log(`[ServerCloner] 📊 Extraction complete:`, {
        roles: extractedData.roles.length,
        channels: extractedData.channels.length,
        categories: extractedData.categories.length
    });

    // Create new server
    console.log("[ServerCloner] 🏗️ Creating new server...");
    const newGuild = await createGuildFromExtraction(extractedData);
    const newGuildId = newGuild.id;

    await sleep(2000);

    // Clone roles
    console.log("[ServerCloner] 👥 Cloning roles...");
    const roleMapping = await cloneRolesAdvanced(extractedData.roles, newGuildId);
    
    await sleep(1000);

    // Clone channels with all accessible data
    console.log("[ServerCloner] 📁 Cloning channels...");
    await cloneChannelsAdvanced(extractedData, newGuildId, roleMapping);

    // Apply all settings
    console.log("[ServerCloner] ⚙️ Applying server settings...");
    await applyServerSettings(extractedData.settings, newGuildId);

    console.log(`[ServerCloner] ✅ MAXIMAL CLONE COMPLETE!`);
    console.log(`[ServerCloner] 🆔 New server ID: ${newGuildId}`);
}

async function extractAllServerData(guildId: string) {
    const guild = GuildStore.getGuild(guildId);
    const channels = Object.values(ChannelStore.getGuildChannels(guildId));
    const roles = Object.values(RoleStore.getRoles(guildId));
    
    console.log(`[ServerCloner] 📥 Extracting from ${channels.length} channels...`);

    const data = {
        guild: {
            name: guild.name,
            id: guild.id,
            ownerId: guild.ownerId,
            region: guild.region,
            afkTimeout: guild.afkTimeout,
            afkChannelId: guild.afkChannelId,
            systemChannelId: guild.systemChannelId,
            verificationLevel: guild.verificationLevel,
            defaultMessageNotifications: guild.defaultMessageNotifications,
            explicitContentFilter: guild.explicitContentFilter,
            mfaLevel: guild.mfaLevel,
            premiumTier: guild.premiumTier,
            description: guild.description,
            preferredLocale: guild.preferredLocale,
            features: guild.features || []
        },
        icon: null as string | null,
        banner: null as string | null,
        splash: null as string | null,
        roles: [] as any[],
        channels: [] as any[],
        categories: [] as any[],
        settings: {} as any
    };

    // Extract icon
    if (guild.icon) {
        try {
            const iconUrl = `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=1024`;
            const response = await fetch(iconUrl);
            const blob = await response.blob();
            data.icon = await blobToBase64(blob);
            console.log("[ServerCloner] ✅ Icon extracted");
        } catch (e) {
            console.warn("[ServerCloner] ⚠️ Could not extract icon");
        }
    }

    // Extract banner
    if (guild.banner) {
        try {
            const bannerUrl = `https://cdn.discordapp.com/banners/${guild.id}/${guild.banner}.png?size=1024`;
            const response = await fetch(bannerUrl);
            const blob = await response.blob();
            data.banner = await blobToBase64(blob);
            console.log("[ServerCloner] ✅ Banner extracted");
        } catch (e) {
            console.warn("[ServerCloner] ⚠️ Could not extract banner");
        }
    }

    // Extract ALL roles (even if you can't manage them)
    for (const role of roles) {
        data.roles.push({
            id: role.id,
            name: role.name,
            color: role.color,
            hoist: role.hoist,
            position: role.position,
            permissions: role.permissions,
            managed: role.managed,
            mentionable: role.mentionable,
            tags: role.tags,
            icon: role.icon,
            unicodeEmoji: role.unicodeEmoji
        });
    }

    console.log(`[ServerCloner] ✅ Extracted ${data.roles.length} roles`);

    // Extract ALL channels (including ones you might not have access to)
    for (const channel of channels) {
        const channelData = {
            id: channel.id,
            name: channel.name,
            type: channel.type,
            position: channel.position,
            parentId: channel.parent_id,
            topic: channel.topic,
            nsfw: channel.nsfw,
            rateLimitPerUser: channel.rateLimitPerUser,
            bitrate: channel.bitrate,
            userLimit: channel.userLimit,
            rtcRegion: channel.rtcRegion,
            videoQualityMode: channel.videoQualityMode,
            defaultAutoArchiveDuration: channel.defaultAutoArchiveDuration,
            permissionOverwrites: channel.permissionOverwrites || {},
            flags: channel.flags,
            availableTags: channel.availableTags,
            defaultReactionEmoji: channel.defaultReactionEmoji,
            defaultThreadRateLimitPerUser: channel.defaultThreadRateLimitPerUser,
            defaultSortOrder: channel.defaultSortOrder,
            defaultForumLayout: channel.defaultForumLayout
        };

        if (channel.type === 4) {
            data.categories.push(channelData);
        } else {
            data.channels.push(channelData);
        }
    }

    console.log(`[ServerCloner] ✅ Extracted ${data.categories.length} categories`);
    console.log(`[ServerCloner] ✅ Extracted ${data.channels.length} channels`);

    data.settings = {
        verificationLevel: guild.verificationLevel,
        defaultMessageNotifications: guild.defaultMessageNotifications,
        explicitContentFilter: guild.explicitContentFilter,
        afkTimeout: guild.afkTimeout,
        preferredLocale: guild.preferredLocale,
        description: guild.description
    };

    return data;
}

async function createGuildFromExtraction(data: any) {
    const guildData = {
        name: `${data.guild.name} (Clone)`,
        icon: data.icon,
        channels: [],
        system_channel_id: null,
        afk_channel_id: null,
        afk_timeout: data.guild.afkTimeout || 300,
        default_message_notifications: data.guild.defaultMessageNotifications || 0,
        explicit_content_filter: data.guild.explicitContentFilter || 0,
        verification_level: data.guild.verificationLevel || 0
    };

    return await GuildActions.createGuild(guildData);
}

async function cloneRolesAdvanced(roles: any[], newGuildId: string) {
    const roleMapping = new Map();
    
    // Filter and sort roles
    const sortedRoles = roles
        .filter(r => !r.managed && r.name !== "@everyone")
        .sort((a, b) => b.position - a.position);

    console.log(`[ServerCloner] Creating ${sortedRoles.length} roles...`);

    for (const role of sortedRoles) {
        try {
            const roleData: any = {
                name: role.name,
                color: role.color || 0,
                hoist: role.hoist || false,
                mentionable: role.mentionable || false,
                permissions: role.permissions?.toString() || "0"
            };

            if (role.icon) {
                roleData.icon = role.icon;
            }
            if (role.unicodeEmoji) {
                roleData.unicode_emoji = role.unicodeEmoji;
            }

            const response = await fetch(`https://discord.com/api/v9/guilds/${newGuildId}/roles`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": UserStore.getCurrentUser().token
                },
                body: JSON.stringify(roleData)
            });

            if (!response.ok) {
                const error = await response.text();
                console.warn(`[ServerCloner] ⚠️ Failed to create role ${role.name}:`, error);
                continue;
            }

            const newRoleData = await response.json();
            roleMapping.set(role.id, newRoleData.id);
            
            console.log(`[ServerCloner] ✅ Created role: ${role.name}`);
            await sleep(400);
        } catch (e) {
            console.error(`[ServerCloner] ❌ Error creating role ${role.name}:`, e);
        }
    }

    return roleMapping;
}

async function cloneChannelsAdvanced(data: any, newGuildId: string, roleMapping: Map<string, string>) {
    const categoryMapping = new Map();

    // Create categories first
    console.log(`[ServerCloner] Creating ${data.categories.length} categories...`);
    for (const category of data.categories.sort((a, b) => a.position - b.position)) {
        try {
            const permOverwrites = convertPermissionOverwrites(category.permissionOverwrites, roleMapping);
            
            const categoryData: any = {
                name: category.name,
                type: 4,
                position: category.position,
                permission_overwrites: permOverwrites
            };

            const response = await fetch(`https://discord.com/api/v9/guilds/${newGuildId}/channels`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": UserStore.getCurrentUser().token
                },
                body: JSON.stringify(categoryData)
            });

            if (!response.ok) {
                console.warn(`[ServerCloner] ⚠️ Failed to create category: ${category.name}`);
                continue;
            }

            const newCategory = await response.json();
            categoryMapping.set(category.id, newCategory.id);
            
            console.log(`[ServerCloner] ✅ Created category: ${category.name}`);
            await sleep(400);
        } catch (e) {
            console.error(`[ServerCloner] ❌ Error creating category:`, e);
        }
    }

    // Create all other channels
    console.log(`[ServerCloner] Creating ${data.channels.length} channels...`);
    const sortedChannels = data.channels.sort((a, b) => a.position - b.position);

    for (const channel of sortedChannels) {
        try {
            const permOverwrites = convertPermissionOverwrites(channel.permissionOverwrites, roleMapping);
            
            const channelData: any = {
                name: channel.name,
                type: channel.type,
                position: channel.position,
                permission_overwrites: permOverwrites
            };

            if (channel.parentId && categoryMapping.has(channel.parentId)) {
                channelData.parent_id = categoryMapping.get(channel.parentId);
            }

            // Add all possible channel properties
            if (channel.topic) channelData.topic = channel.topic;
            if (channel.nsfw) channelData.nsfw = channel.nsfw;
            if (channel.rateLimitPerUser) channelData.rate_limit_per_user = channel.rateLimitPerUser;
            if (channel.bitrate) channelData.bitrate = channel.bitrate;
            if (channel.userLimit) channelData.user_limit = channel.userLimit;
            if (channel.rtcRegion) channelData.rtc_region = channel.rtcRegion;
            if (channel.videoQualityMode) channelData.video_quality_mode = channel.videoQualityMode;
            if (channel.defaultAutoArchiveDuration) channelData.default_auto_archive_duration = channel.defaultAutoArchiveDuration;

            const response = await fetch(`https://discord.com/api/v9/guilds/${newGuildId}/channels`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": UserStore.getCurrentUser().token
                },
                body: JSON.stringify(channelData)
            });

            if (!response.ok) {
                console.warn(`[ServerCloner] ⚠️ Failed to create channel: ${channel.name}`);
                continue;
            }

            console.log(`[ServerCloner] ✅ Created channel: ${channel.name}`);
            await sleep(400);
        } catch (e) {
            console.error(`[ServerCloner] ❌ Error creating channel:`, e);
        }
    }
}

function convertPermissionOverwrites(overwrites: any, roleMapping: Map<string, string>) {
    if (!overwrites) return [];
    
    return Object.values(overwrites).map((ow: any) => {
        let newId = ow.id;
        if (ow.type === 0) { // Role
            newId = roleMapping.get(ow.id) || ow.id;
        }
        
        return {
            id: newId,
            type: ow.type,
            allow: ow.allow?.toString() || "0",
            deny: ow.deny?.toString() || "0"
        };
    }).filter(ow => roleMapping.has(ow.id) || ow.type === 1);
}

async function applyServerSettings(settings: any, newGuildId: string) {
    try {
        const updateData: any = {
            verification_level: settings.verificationLevel,
            default_message_notifications: settings.defaultMessageNotifications,
            explicit_content_filter: settings.explicitContentFilter,
            afk_timeout: settings.afkTimeout
        };

        if (settings.description) {
            updateData.description = settings.description;
        }

        await fetch(`https://discord.com/api/v9/guilds/${newGuildId}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                "Authorization": UserStore.getCurrentUser().token
            },
            body: JSON.stringify(updateData)
        });
        
        console.log("[ServerCloner] ✅ Applied server settings");
    } catch (e) {
        console.error("[ServerCloner] ❌ Failed to apply settings:", e);
    }
}

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}
