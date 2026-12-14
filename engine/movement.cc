/*
 * How the hero moves, for travel and exploring: the terrain they can step
 * on now and the terrain that hurts them there, and the companions they can
 * push past.
 *
 * Terrain: tome2 decides a step in move_player with player_can_enter (what
 * flying, levitation, climbing, tree walking and the rest let the hero
 * enter) and, before it, one rule of its own: a dark pit needs levitation,
 * so a flyer without it is told "You can't cross the chasm." `hero_can_step`
 * is both. What hurts is the terrain's own effect (f_info's E: line, as
 * apply_effect deals it every turn to whoever stands there, flying or not)
 * unless the hero is immune to its element, and deep water, where a laden
 * hero without levitation or a way to breathe drowns (process_world).
 *
 * Pushing past: tome2 swaps places with a companion (move_player's "You
 * push past") when the hero's grid is floor or the companion passes walls,
 * and puts the hero on the companion's grid with no more than
 * player_can_enter. The wrap of move_player swaps instead wherever the
 * companion can stand by its own way of moving (process_monster's: floor,
 * flying over pits, trees and rubble, a spider in a web, a ghost in a wall,
 * and monster_can_cross_terrain's water and lava) and the hero can step,
 * on tome2's other conditions. A companion that cannot stand where the
 * hero is steps aside instead, onto an empty grid beside it where it can
 * and would walk, so a hero levitating over a pit among companions that
 * cannot fly is not shut in by them; with nowhere to go, or where the hero
 * cannot step (tome2 would attack it), it stays in the way. A jackal is
 * never pushed into lava, nor a hero without levitation onto a pit.
 *
 * Copyright (c) 1997 Ben Harrison, and others
 *
 * This software may be copied and distributed for educational, research,
 * and not for profit purposes provided that this copyright and statement
 * are included in all such copies.
 */

#include "cave.hpp"
#include "cave_type.hpp"
#include "cmd1.hpp"
#include "defines.hpp"
#include "feature_flag.hpp"
#include "feature_type.hpp"
#include "game.hpp"
#include "monster1.hpp"
#include "monster2.hpp"
#include "monster3.hpp"
#include "monster_race.hpp"
#include "monster_race_flag.hpp"
#include "monster_type.hpp"
#include "object2.hpp"
#include "object_type.hpp"
#include "player_type.hpp"
#include "tables.hpp"
#include "util.hpp"
#include "variable.hpp"
#include "xtra1.hpp"

#include "json.hpp"

#include <algorithm>

/* The hero can step onto the feature now, as move_player allows. */
bool hero_can_step(int feat)
{
	if ((feat == FEAT_DARK_PIT) && !p_ptr->ffall) return false;
	return player_can_enter(static_cast<byte>(feat));
}

/* Standing on the feature hurts the hero now: its effect, unless immune to it, or drowning in deep water. */
static bool hero_harmed_by(int feat)
{
	if ((feat == FEAT_DEEP_WATER) && !p_ptr->ffall && !p_ptr->magical_breath && !p_ptr->water_breath &&
	    (calc_total_weight() > weight_limit() / 2))
	{
		return true;
	}
	auto const &f = game->edit_data.f_info[feat];
	for (int i = 0; i < 4; i++)
	{
		if (!f.d_frequency[i] || (!f.d_dice[i] && !f.d_side[i])) continue;
		switch (f.d_type[i])
		{
		case GF_FIRE: if (!p_ptr->immune_fire) return true; break;
		case GF_COLD: if (!p_ptr->immune_cold) return true; break;
		case GF_NETHER: if (!p_ptr->immune_neth) return true; break;
		default: return true;
		}
	}
	return false;
}

/*
 * The hero's terrain, by feature index: `passes`, what tome2 does not let one
 * walk on but the hero can step on now (trees for a tree walker, pits and
 * rubble for a flyer); `barred`, what one walks on but the hero cannot (a web
 * outside a spider's form, deep water or lava on the world map for a hero
 * tome2 keeps out of it); `harms`, what hurts the hero standing there. Walls
 * that neither flying nor climbing passes (tome2 counts trees as walls) are
 * left out of `passes`, so walking through them in a wraith's form shapes no
 * journey.
 */
void json_terrain(JsonWriter &w)
{
	auto const &f_info = game->edit_data.f_info;
	std::size_t const count = std::min<std::size_t>(f_info.size(), 256);
	w.key("passes").begin_array();
	for (std::size_t i = 0; i < count; i++)
	{
		auto const flags = f_info[i].flags;
		bool const wall = (flags & FF_WALL) && !(flags & (FF_CAN_FLY | FF_CAN_CLIMB));
		if ((flags & FF_NO_WALK) && !wall && hero_can_step(i)) w.value(static_cast<long>(i));
	}
	w.end_array();
	w.key("barred").begin_array();
	for (std::size_t i = 0; i < count; i++)
	{
		if (!(f_info[i].flags & FF_NO_WALK) && !hero_can_step(i)) w.value(static_cast<long>(i));
	}
	w.end_array();
	w.key("harms").begin_array();
	for (std::size_t i = 0; i < count; i++)
	{
		if (hero_harmed_by(i)) w.value(static_cast<long>(i));
	}
	w.end_array();
}

/* The creature can stand on the grid by its own way of moving (process_monster, monster_can_cross_terrain). */
static bool creature_can_stand(monster_type const *m_ptr, int y, int x)
{
	auto const r_ptr = m_ptr->race();
	auto const feat = cave[y][x].feat;
	auto const flags = game->edit_data.f_info[feat].flags;
	if (!monster_can_cross_terrain(feat, r_ptr)) return false;
	if (flags & FF_FLOOR) return true;
	if (flags & FF_PERMANENT) return false;
	return ((flags & (FF_CAN_FLY | FF_CAN_LEVITATE)) && (r_ptr->flags & RF_CAN_FLY)) ||
	       ((flags & FF_CAN_PASS) && (r_ptr->flags & RF_PASS_WALL)) ||
	       ((flags & FF_WEB) && (r_ptr->flags & RF_SPIDER));
}

/* The hero pushes past the creature when stepping into it from where it can take their place: tome2's conditions but the place, and those under which a step goes where it is meant to. */
bool hero_pushes_past(monster_type const *m_ptr)
{
	auto const body = game->edit_data.r_info[p_ptr->body_monster].flags;
	bool const steady = p_ptr->disembodied || !(body & (RF_RAND_25 | RF_RAND_50));
	return (is_friend(m_ptr) > 0) && m_ptr->ml && steady && !p_ptr->confused && !p_ptr->image && !p_ptr->stun &&
	       !p_ptr->tim_roots && !p_ptr->wild_mode &&
	       (p_ptr->inventory[INVEN_WIELD].artifact_name != "'Stormbringer'");
}

/* The creature can take the hero's place now: where it can stand, or as a wall passer where it can cross the terrain. */
static bool takes_hero_place(monster_type const *m_ptr)
{
	auto const feat = cave[p_ptr->py][p_ptr->px].feat;
	return creature_can_stand(m_ptr, p_ptr->py, p_ptr->px) ||
	       ((m_ptr->race()->flags & RF_PASS_WALL) && monster_can_cross_terrain(feat, m_ptr->race()));
}

/* An empty grid beside the creature, not the hero's, where it can stand and would walk (no glyph or rune): where it steps aside to. */
static bool room_aside(monster_type const *m_ptr, int &ay, int &ax)
{
	if (m_ptr->race()->flags & RF_NEVER_MOVE) return false;
	for (int i = 0; i < 8; i++)
	{
		int const y = m_ptr->fy + ddy_ddd[i];
		int const x = m_ptr->fx + ddx_ddd[i];
		if (!in_bounds(y, x) || ((y == p_ptr->py) && (x == p_ptr->px))) continue;
		auto const &c = cave[y][x];
		if (c.m_idx || c.inscription || (c.feat == FEAT_GLYPH) || (c.feat == FEAT_MINOR_GLYPH)) continue;
		if (!creature_can_stand(m_ptr, y, x)) continue;
		ay = y;
		ax = x;
		return true;
	}
	return false;
}

/* The creature makes way for the hero stepping into it from where they stand: it takes their place or steps aside. */
bool makes_way(monster_type const *m_ptr)
{
	int y, x;
	return takes_hero_place(m_ptr) || room_aside(m_ptr, y, x);
}

extern "C" {

void __real__Z11move_playerii(int dir, int do_pickup);

void __wrap__Z11move_playerii(int dir, int do_pickup)
{
	auto const oy = p_ptr->py;
	auto const ox = p_ptr->px;
	auto const y = oy + ddy[dir];
	auto const x = ox + ddx[dir];
	auto const m_idx = in_bounds(y, x) ? cave[y][x].m_idx : 0;
	monster_type *m_ptr = &m_list[m_idx];
	if (!m_idx || !hero_pushes_past(m_ptr))
	{
		__real__Z11move_playerii(dir, do_pickup);
		return;
	}

	bool const steps = hero_can_step(cave[y][x].feat);
	bool const swaps = steps && takes_hero_place(m_ptr);
	bool const tome2_swaps = (cave_floor_bold(oy, ox) || (m_ptr->race()->flags & RF_PASS_WALL)) && player_can_enter(cave[y][x].feat);
	int ny = oy;
	int nx = ox;
	bool const aside = steps && !swaps && room_aside(m_ptr, ny, nx);
	if (swaps && tome2_swaps)
	{
		__real__Z11move_playerii(dir, do_pickup);
		return;
	}

	char m_name[80];
	monster_desc(m_name, m_ptr, 0);
	if (!swaps && !aside)
	{
		/* Where tome2 would swap onto ground one of them cannot stand on, or attack a companion the hero cannot step to. */
		msg_format("%^s is in your way!", m_name);
		energy_use = 0;
		disturb();
		return;
	}

	m_ptr->csleep = 0;
	m_ptr->fy = ny;
	m_ptr->fx = nx;
	cave[ny][nx].m_idx = m_idx;
	cave[y][x].m_idx = 0;

	__real__Z11move_playerii(dir, do_pickup);

	bool const moved = (p_ptr->py != oy) || (p_ptr->px != ox);
	if (!m_ptr->r_idx) return;
	if (moved)
	{
		msg_format("You push past %s.", m_name);
		monster_race_track(m_ptr->r_idx, m_ptr->ego);
		health_track(m_idx);
		update_mon(m_idx, true);
		lite_spot(ny, nx);
	}
	else if ((cave[ny][nx].m_idx == m_idx) && !cave[y][x].m_idx)
	{
		/* The step did not happen (a quest forbade it): the companion goes back. */
		m_ptr->fy = y;
		m_ptr->fx = x;
		cave[y][x].m_idx = m_idx;
		cave[ny][nx].m_idx = 0;
		update_mon(m_idx, true);
		lite_spot(ny, nx);
		lite_spot(y, x);
	}
}

}
