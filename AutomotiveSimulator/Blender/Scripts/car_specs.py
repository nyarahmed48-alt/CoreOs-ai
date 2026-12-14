"""Vehicle line-up. All brands, names and designs are original/fictional.
Profiles are (x, value) keys along the car: +X forward, metres.
  ZB  underside height, ZT  shoulder / deck height, HW  half width
  ZTOP roof line over the greenhouse range GH=(rear x, front x)
"""

BASE = dict(shoulder=(0.95, 0.88), gh_w=0.875, tumble=0.16, rear_seats=True, segs=64,
            spoiler_lip=False, taxi_sign=False, roof_rails=False, wing=False, bed=None,
            grille_h=0.085, trunk_x=None, rear_line_z=None, lip=False, exhaust_z=None)

SPECS = {

 "sable": dict(head_style="wrap", tail_style="bar", brand="Corvan", model="Sable", badge="SABLE", paint=(0.03, 0.30, 0.38), cls="Mid-size sedan",
   wood=(0.16, 0.07, 0.03), info=(0.30, 0.17, 0.05, -0.15), tumble=0.17,
   L=2.46,
   ZB=[(-2.46, 0.44), (-2.36, 0.34), (-2.15, 0.26), (-1.9, 0.20), (-1.55, 0.18), (1.65, 0.18), (2.0, 0.20), (2.3, 0.25), (2.46, 0.33)],
   ZT=[(-2.46, 0.74), (-2.40, 0.90), (-2.27, 0.985), (-2.0, 1.0), (-1.6, 0.995), (-1.2, 0.98), (0.0, 0.955), (1.0, 0.925), (1.6, 0.85), (2.05, 0.77), (2.32, 0.70), (2.46, 0.52)],
   HW=[(-2.46, 0.66), (-2.40, 0.82), (-2.27, 0.89), (-2.0, 0.915), (-1.4, 0.92), (1.4, 0.92), (2.0, 0.90), (2.3, 0.84), (2.42, 0.74), (2.46, 0.58)],
   ZTOP=[(-1.50, 1.00), (-1.30, 1.12), (-1.0, 1.30), (-0.7, 1.405), (-0.35, 1.445), (0.05, 1.445), (0.35, 1.40), (0.65, 1.25), (0.97, 0.94)],
   GH=(-1.50, 0.97), glass=dict(side=(-1.22, 0.70), b=(-0.32, -0.20), ws=0.34, rw=-0.92),
   axles=(1.42, -1.41), wheel_r=0.345, track=(0.80, 0.80),
   doors=[0.86, -0.27, -1.02], sill_z=0.28, handle_z=0.87, handles=[(0.30, 0.13), (-0.58, -0.76)],
   mirror=(0.79, 1.0, 1.0), head=(0.69, 0.42, 0.84), tail=(0.89, 0.86), grille=(0.36, 0.62), grille_h=0.13, intake=0.30,
   diffuser=0.30, exhaust=[-0.50, 0.50], exhaust_z=0.30, trunk_x=-1.55, rear_line_z=0.83,
   rear_logo_z=0.93, wordmark_z=0.75, side_script=(1.10, 0.58)),

 "crest": dict(head_style="split2", tail_style="bar", brand="Brannock", model="Crest", badge="CREST", paint=(0.20, 0.24, 0.20), cls="Mid-size crossover", roof_rails=True,
   info=(0.17, 0.29, 0.06, -0.12), shoulder=(0.97, 0.92), gh_w=0.89, tumble=0.12,
   L=2.39,
   ZB=[(-2.39, 0.50), (-2.30, 0.40), (-2.08, 0.32), (-1.8, 0.27), (1.7, 0.27), (2.0, 0.30), (2.27, 0.37), (2.39, 0.47)],
   ZT=[(-2.39, 0.97), (-2.34, 1.07), (-2.22, 1.10), (-1.9, 1.10), (0.0, 1.07), (1.0, 1.05), (1.6, 0.99), (2.05, 0.94), (2.28, 0.89), (2.39, 0.74)],
   HW=[(-2.39, 0.78), (-2.33, 0.90), (-2.18, 0.95), (-1.6, 0.965), (1.6, 0.965), (2.05, 0.94), (2.28, 0.87), (2.39, 0.72)],
   ZTOP=[(-2.12, 1.12), (-2.06, 1.36), (-1.92, 1.60), (-1.65, 1.70), (-0.5, 1.72), (0.3, 1.71), (0.62, 1.58), (0.92, 1.36), (1.12, 1.10)],
   GH=(-2.12, 1.12), glass=dict(side=(-1.80, 0.82), b=(-0.38, -0.26), ws=0.52, rw=-1.92),
   axles=(1.43, -1.42), wheel_r=0.375, track=(0.83, 0.83),
   doors=[1.0, -0.32, -1.04], sill_z=0.36, handle_z=1.0, handles=[(0.38, 0.20), (-0.64, -0.82)],
   mirror=(0.95, 1.05, 1.17), head=(0.86, 0.50, 0.90), tail=(1.06, 0.92), grille=(0.70, 0.50), grille_h=0.17, intake=0.42,
   diffuser=0.42, exhaust=[-0.55, 0.55], exhaust_z=0.40, rear_logo_z=1.20, wordmark_z=0.95, side_script=(1.15, 0.74)),
 "solenne": dict(head_style="wrap", tail_style="bar", brand="Veyra", model="Solenne", badge="SOLENNE S", paint=(0.012, 0.035, 0.11), cls="Luxury sports sedan",
   L=2.50,
   ZB=[(-2.50, 0.40), (-2.40, 0.32), (-2.20, 0.25), (-1.95, 0.20), (-1.6, 0.175), (1.7, 0.175), (2.05, 0.19), (2.30, 0.23), (2.50, 0.34)],
   ZT=[(-2.50, 0.72), (-2.44, 0.87), (-2.30, 0.965), (-2.0, 1.0), (-1.6, 1.0), (-1.3, 0.985), (0.0, 0.955), (1.0, 0.935), (1.6, 0.865), (2.1, 0.80), (2.35, 0.74), (2.50, 0.60)],
   HW=[(-2.50, 0.66), (-2.44, 0.83), (-2.30, 0.91), (-2.0, 0.945), (-1.5, 0.955), (-0.3, 0.935), (0.6, 0.94), (1.45, 0.95), (2.0, 0.925), (2.3, 0.87), (2.44, 0.78), (2.50, 0.60)],
   ZTOP=[(-1.42, 1.00), (-1.25, 1.10), (-1.0, 1.27), (-0.75, 1.375), (-0.45, 1.425), (-0.1, 1.432), (0.2, 1.40), (0.45, 1.29), (0.72, 1.13), (1.0, 0.955)],
   GH=(-1.42, 1.0), glass=dict(side=(-1.12, 0.70), b=(-0.34, -0.22), ws=0.30, rw=-0.80),
   axles=(1.45, -1.50), wheel_r=0.356, track=(0.815, 0.825),
   doors=[0.88, -0.30, -1.06], sill_z=0.27, handle_z=0.865, handles=[(0.30, 0.12), (-0.62, -0.80)],
   mirror=(0.80, 1.035, 1.005), head=(0.675, 0.30, 0.81), tail=(0.885, 0.88), grille=(0.50, 0.42), intake=0.33,
   diffuser=0.30, exhaust=[-0.56, -0.43, 0.43, 0.56], exhaust_z=0.29, trunk_x=-1.48, rear_line_z=0.80, lip=True,
   rear_logo_z=0.90, wordmark_z=0.74, side_script=(1.10, 0.58)),

 "aurelle": dict(head_style="cring", tail_style="bar", brand="Veyra", model="Aurelle", badge="AURELLE", paint=(0.006, 0.006, 0.008), cls="Luxury limousine",
   L=2.65,
   ZB=[(-2.65, 0.42), (-2.55, 0.34), (-2.35, 0.26), (-2.05, 0.20), (-1.7, 0.18), (1.8, 0.18), (2.2, 0.20), (2.45, 0.25), (2.65, 0.36)],
   ZT=[(-2.65, 0.78), (-2.59, 0.92), (-2.44, 1.01), (-2.1, 1.04), (-1.7, 1.04), (-1.4, 1.03), (0.0, 1.00), (1.1, 0.985), (1.7, 0.93), (2.25, 0.87), (2.50, 0.81), (2.65, 0.66)],
   HW=[(-2.65, 0.70), (-2.59, 0.86), (-2.44, 0.94), (-2.1, 0.965), (-1.5, 0.97), (1.6, 0.97), (2.15, 0.95), (2.45, 0.90), (2.59, 0.82), (2.65, 0.66)],
   ZTOP=[(-1.62, 1.05), (-1.45, 1.20), (-1.2, 1.38), (-0.9, 1.48), (-0.5, 1.51), (0.2, 1.51), (0.5, 1.45), (0.8, 1.27), (1.08, 1.00)],
   GH=(-1.62, 1.08), glass=dict(side=(-1.30, 0.78), b=(-0.36, -0.22), ws=0.42, rw=-0.95),
   axles=(1.62, -1.58), wheel_r=0.37, track=(0.83, 0.84),
   doors=[1.00, -0.30, -1.15], sill_z=0.28, handle_z=0.91, handles=[(0.38, 0.20), (-0.66, -0.84)],
   mirror=(0.88, 1.05, 1.06), head=(0.74, 0.34, 0.86), tail=(0.92, 0.90), grille=(0.56, 0.48), grille_h=0.13, intake=0.34,
   diffuser=0.31, exhaust=[-0.50, 0.50], exhaust_z=0.29, trunk_x=-1.65, rear_line_z=0.84,
   rear_logo_z=0.96, wordmark_z=0.78, side_script=(1.25, 0.60)),

 "meridian": dict(head_style="retro", tail_style="split", brand="Corvan", model="Meridian", badge="MERIDIAN", paint=(0.85, 0.55, 0.02), cls="Taxi sedan", taxi_sign=True,
   L=2.37,
   ZB=[(-2.37, 0.42), (-2.25, 0.33), (-2.05, 0.27), (-1.8, 0.21), (-1.5, 0.19), (1.5, 0.19), (1.9, 0.21), (2.2, 0.26), (2.37, 0.38)],
   ZT=[(-2.37, 0.76), (-2.31, 0.90), (-2.18, 0.98), (-1.9, 1.01), (-1.5, 1.01), (-1.2, 1.0), (0.0, 0.98), (0.95, 0.96), (1.5, 0.90), (2.0, 0.84), (2.25, 0.78), (2.37, 0.64)],
   HW=[(-2.37, 0.66), (-2.31, 0.80), (-2.18, 0.87), (-1.9, 0.90), (-1.4, 0.91), (1.4, 0.91), (1.9, 0.89), (2.2, 0.84), (2.31, 0.76), (2.37, 0.62)],
   ZTOP=[(-1.35, 1.02), (-1.15, 1.18), (-0.9, 1.36), (-0.6, 1.45), (-0.2, 1.47), (0.2, 1.45), (0.45, 1.36), (0.7, 1.18), (0.95, 0.99)],
   GH=(-1.35, 0.95), glass=dict(side=(-1.08, 0.66), b=(-0.30, -0.18), ws=0.30, rw=-0.78),
   axles=(1.38, -1.38), wheel_r=0.33, track=(0.78, 0.78),
   doors=[0.84, -0.24, -0.98], sill_z=0.29, handle_z=0.88, handles=[(0.30, 0.14), (-0.56, -0.72)],
   mirror=(0.78, 0.99, 1.02), head=(0.70, 0.28, 0.78), tail=(0.90, 0.84), grille=(0.52, 0.36), intake=0.34,
   diffuser=0.32, exhaust=[-0.45], exhaust_z=0.30, trunk_x=-1.40, rear_line_z=0.82,
   rear_logo_z=0.93, wordmark_z=0.76, side_script=(1.05, 0.60)),

 "wren": dict(head_style="cring", tail_style="split", brand="Kestrel", model="Wren", badge="WREN", paint=(0.45, 0.02, 0.025), cls="Hatchback",
   L=2.03,
   ZB=[(-2.03, 0.42), (-1.95, 0.32), (-1.75, 0.24), (-1.5, 0.20), (1.3, 0.20), (1.65, 0.23), (1.9, 0.28), (2.03, 0.38)],
   ZT=[(-2.03, 0.85), (-1.98, 0.95), (-1.85, 0.98), (-1.5, 0.97), (0.0, 0.95), (0.75, 0.94), (1.2, 0.86), (1.65, 0.79), (1.9, 0.74), (2.03, 0.62)],
   HW=[(-2.03, 0.70), (-1.97, 0.83), (-1.8, 0.88), (-1.3, 0.89), (1.2, 0.89), (1.65, 0.86), (1.9, 0.80), (2.03, 0.64)],
   ZTOP=[(-1.90, 1.0), (-1.86, 1.20), (-1.75, 1.40), (-1.5, 1.47), (-0.6, 1.48), (0.1, 1.46), (0.4, 1.34), (0.75, 0.97)],
   GH=(-1.90, 0.75), glass=dict(side=(-1.62, 0.55), b=(-0.60, -0.48), ws=0.20, rw=-1.55),
   axles=(1.28, -1.30), wheel_r=0.315, track=(0.77, 0.77),
   doors=[0.62, -0.54, -0.96], sill_z=0.29, handle_z=0.88, handles=[(0.10, -0.05), (-0.80, -0.93)],
   mirror=(0.60, 0.97, 1.01), head=(0.72, 0.30, 0.80), tail=(0.96, 0.84), grille=(0.48, 0.32), intake=0.34,
   diffuser=0.32, exhaust=[-0.40], exhaust_z=0.31, rear_logo_z=1.10, wordmark_z=0.80, side_script=(0.95, 0.62),
   spoiler_lip=True),

 "mote": dict(head_style="quad", tail_style="round", brand="Kestrel", model="Mote", badge="MOTE", paint=(0.04, 0.33, 0.32), cls="Compact city car", rear_seats=False,
   L=1.78,
   ZB=[(-1.78, 0.40), (-1.7, 0.31), (-1.5, 0.24), (-1.3, 0.20), (1.15, 0.20), (1.45, 0.23), (1.68, 0.28), (1.78, 0.38)],
   ZT=[(-1.78, 0.88), (-1.73, 0.97), (-1.6, 1.0), (-1.3, 0.99), (0.0, 0.96), (0.65, 0.95), (1.05, 0.86), (1.45, 0.78), (1.68, 0.72), (1.78, 0.60)],
   HW=[(-1.78, 0.66), (-1.72, 0.76), (-1.55, 0.81), (-1.1, 0.82), (1.05, 0.82), (1.45, 0.79), (1.68, 0.73), (1.78, 0.58)],
   ZTOP=[(-1.68, 1.0), (-1.64, 1.25), (-1.55, 1.45), (-1.3, 1.52), (-0.4, 1.53), (0.15, 1.50), (0.40, 1.36), (0.65, 0.97)],
   GH=(-1.68, 0.65), glass=dict(side=(-1.40, 0.48), b=None, ws=0.12, rw=-1.32),
   axles=(1.20, -1.20), wheel_r=0.30, track=(0.70, 0.70),
   doors=[0.52, -0.62], sill_z=0.29, handle_z=0.88, handles=[(-0.40, -0.55)],
   mirror=(0.50, 0.90, 1.00), head=(0.70, 0.26, 0.72), tail=(1.00, 0.76), grille=(0.46, 0.26), intake=0.33,
   diffuser=0.32, exhaust=[-0.35], exhaust_z=0.30, rear_logo_z=1.13, wordmark_z=0.82, side_script=(0.80, 0.60)),

 "atlas": dict(head_style="quad", tail_style="vertical", brand="Brannock", model="Atlas", badge="ATLAS", paint=(0.55, 0.56, 0.58), cls="SUV", roof_rails=True,
   shoulder=(0.975, 0.93), gh_w=0.90, tumble=0.10,
   L=2.43,
   ZB=[(-2.43, 0.50), (-2.33, 0.40), (-2.1, 0.31), (-1.8, 0.27), (1.7, 0.27), (2.0, 0.30), (2.3, 0.38), (2.43, 0.48)],
   ZT=[(-2.43, 0.95), (-2.38, 1.08), (-2.25, 1.12), (-1.9, 1.12), (0.0, 1.10), (1.0, 1.09), (1.6, 1.03), (2.1, 0.98), (2.33, 0.92), (2.43, 0.78)],
   HW=[(-2.43, 0.78), (-2.37, 0.90), (-2.2, 0.955), (-1.6, 0.975), (1.6, 0.975), (2.1, 0.95), (2.33, 0.88), (2.43, 0.74)],
   ZTOP=[(-2.22, 1.14), (-2.18, 1.40), (-2.05, 1.70), (-1.8, 1.75), (-0.5, 1.76), (0.3, 1.75), (0.65, 1.62), (0.95, 1.40), (1.15, 1.13)],
   GH=(-2.22, 1.15), glass=dict(side=(-1.95, 0.85), b=(-0.40, -0.28), ws=0.55, rw=-2.0),
   axles=(1.46, -1.46), wheel_r=0.38, track=(0.83, 0.83),
   doors=[1.03, -0.34, -1.05], sill_z=0.36, handle_z=1.02, handles=[(0.40, 0.22), (-0.66, -0.84)],
   mirror=(0.98, 1.06, 1.20), head=(0.86, 0.36, 0.86), tail=(1.08, 0.90), grille=(0.66, 0.50), grille_h=0.15, intake=0.44,
   diffuser=0.42, exhaust=[-0.55, 0.55], exhaust_z=0.40, rear_logo_z=1.25, wordmark_z=0.96, side_script=(1.20, 0.75)),

 "vanta": dict(head_style="split2", tail_style="round", brand="Aurex", model="Vanta", badge="VANTA", paint=(0.85, 0.20, 0.015), cls="Supercar", rear_seats=False, wing=True,
   gh_w=0.80, tumble=0.18,
   L=2.28,
   ZB=[(-2.28, 0.34), (-2.18, 0.26), (-1.95, 0.18), (-1.6, 0.13), (1.6, 0.13), (1.95, 0.15), (2.15, 0.18), (2.28, 0.24)],
   ZT=[(-2.28, 0.80), (-2.2, 0.88), (-2.0, 0.90), (-1.5, 0.92), (-0.8, 0.90), (0.0, 0.82), (0.5, 0.80), (1.0, 0.79), (1.45, 0.76), (1.9, 0.64), (2.15, 0.52), (2.28, 0.38)],
   HW=[(-2.28, 0.80), (-2.2, 0.93), (-1.9, 1.0), (-1.45, 1.0), (-0.6, 0.95), (0.6, 0.95), (1.35, 0.99), (1.9, 0.96), (2.15, 0.88), (2.28, 0.70)],
   ZTOP=[(-1.25, 0.94), (-1.0, 1.02), (-0.7, 1.10), (-0.35, 1.15), (0.0, 1.14), (0.25, 1.08), (0.55, 0.95), (0.85, 0.79)],
   GH=(-1.25, 0.85), glass=dict(side=(-0.75, 0.55), b=None, ws=0.05, rw=-0.85),
   axles=(1.38, -1.32), wheel_r=0.335, track=(0.85, 0.87),
   doors=[0.95, -0.70], sill_z=0.22, handle_z=0.80, handles=[(-0.50, -0.64)],
   mirror=(0.62, 1.08, 0.88), head=(0.56, 0.40, 0.86), tail=(0.80, 0.92), grille=(0.26, 0.55), grille_h=0.07, intake=0.22,
   diffuser=0.26, exhaust=[-0.10, 0.10], exhaust_z=0.42, rear_logo_z=0.86, wordmark_z=0.66, side_script=(1.15, 0.42), lip=True),

 "ridge": dict(head_style="truck", tail_style="vertical", brand="Brannock", model="Ridge", badge="RIDGE", paint=(0.10, 0.13, 0.17), cls="Pickup truck", rear_seats=False,
   shoulder=(0.985, 0.95), gh_w=0.93, tumble=0.08,
   L=2.68,
   ZB=[(-2.68, 0.55), (-2.6, 0.42), (-2.3, 0.34), (-2.0, 0.30), (1.9, 0.30), (2.3, 0.36), (2.55, 0.45), (2.68, 0.55)],
   ZT=[(-2.68, 1.10), (-2.63, 1.17), (-2.4, 1.18), (-0.6, 1.18), (0.4, 1.17), (1.2, 1.15), (2.0, 1.12), (2.45, 1.06), (2.68, 0.92)],
   HW=[(-2.68, 0.92), (-2.6, 0.99), (-2.2, 1.0), (2.2, 1.0), (2.5, 0.96), (2.68, 0.86)],
   ZTOP=[(-0.62, 1.20), (-0.58, 1.80), (-0.45, 1.85), (0.4, 1.86), (0.75, 1.75), (1.05, 1.50), (1.25, 1.19)],
   GH=(-0.62, 1.25), glass=dict(side=(-0.50, 1.0), b=(0.22, 0.32), ws=0.72, rw=-0.54),
   axles=(1.72, -1.68), wheel_r=0.40, track=(0.86, 0.86),
   doors=[1.20, 0.27, -0.55], sill_z=0.42, handle_z=1.08, handles=[(0.90, 0.72), (-0.04, -0.20)],
   mirror=(1.08, 1.10, 1.30), head=(0.98, 0.40, 0.88), tail=(1.00, 0.93), grille=(0.80, 0.62), grille_h=0.20, intake=0.50,
   diffuser=0.48, exhaust=[-0.70], exhaust_z=0.40, rear_logo_z=0.86, wordmark_z=0.80, side_script=(1.40, 0.82),
   bed=(-2.58, -0.66, 0.66), rear_line_z=0.65),

 "haul": dict(head_style="split2", tail_style="vertical", brand="Corvan", model="Haul", badge="HAUL", paint=(0.82, 0.83, 0.84), cls="Commercial van", rear_seats=False,
   shoulder=(0.985, 0.96), gh_w=0.97, tumble=0.05,
   L=2.60,
   ZB=[(-2.6, 0.45), (-2.5, 0.35), (-2.2, 0.27), (1.9, 0.27), (2.3, 0.32), (2.5, 0.40), (2.6, 0.50)],
   ZT=[(-2.6, 1.00), (-2.55, 1.05), (-2.4, 1.06), (1.2, 1.06), (1.8, 1.02), (2.3, 0.96), (2.5, 0.90), (2.6, 0.78)],
   HW=[(-2.6, 0.92), (-2.52, 0.99), (-2.2, 1.0), (2.2, 1.0), (2.5, 0.96), (2.6, 0.86)],
   ZTOP=[(-2.55, 1.08), (-2.53, 2.20), (-2.45, 2.25), (0.9, 2.26), (1.3, 2.10), (1.65, 1.55), (1.85, 1.08)],
   GH=(-2.55, 1.85), glass=dict(side=(0.95, 1.55), b=None, ws=1.28, rw=-99),
   axles=(1.68, -1.62), wheel_r=0.36, track=(0.84, 0.84),
   doors=[1.62, 0.93, 0.30, -0.95], sill_z=0.34, handle_z=1.00, handles=[(1.20, 1.04), (0.20, 0.04)],
   mirror=(1.55, 1.12, 1.35), head=(0.84, 0.40, 0.88), tail=(1.10, 0.95), grille=(0.62, 0.50), grille_h=0.12, intake=0.42,
   diffuser=0.38, exhaust=[-0.60], exhaust_z=0.33, rear_logo_z=1.55, wordmark_z=1.35, side_script=(1.95, 0.70),
   rear_line_z=None),
}

STYLE = {  # rim / steering wheel / dashboard / engine per car
    "sable": ("multi10", "modern", "binnacle", "i4"), "crest": ("y5", "modern", "classic", "i4t"),
    "solenne": ("split5", "sport", "wide", "v8"), "aurelle": ("multi10", "modern", "wide", "v8"),
    "meridian": ("steel", "modern", "classic", "i4"), "wren": ("mesh", "sport", "binnacle", "i4t"),
    "mote": ("turbine", "modern", "wide", "ev"), "atlas": ("six", "truck", "binnacle", "v8"),
    "vanta": ("y5", "sport", "wide", "v8"), "ridge": ("six", "truck", "classic", "v8"),
    "haul": ("steel", "truck", "classic", "diesel"),
}
for k, (r, sw, d, e) in STYLE.items():
    SPECS[k].update(rim_style=r, sw_style=sw, dash_style=d, engine=e)

def derive(base, **kw):
    d = dict(SPECS[base]); d.update(kw); return d
SPECS["sentinel"] = derive("sable", brand="Corvan", model="Sentinel", badge="SENTINEL", paint=(0.01, 0.01, 0.012), cls="Police interceptor",
    lightbar="police", livery="police", push_bar=True, rim_style="steel", wood=None, head_style="quad", dash_style="classic")
SPECS["warden"] = derive("ridge", model="Warden", badge="WARDEN", paint=(0.9, 0.9, 0.88), cls="Highway service truck (DOT)",
    lightbar="dot", livery="dot", rim_style="steel")
SPECS["vigil"] = derive("atlas", brand="Brannock", model="Vigil", badge="VIGIL", paint=(0.93, 0.93, 0.92), cls="Traffic police SUV",
    lightbar="police", livery="traffic", push_bar=True, rim_style="y5", wood=None,
    head_style="split2", tail_style="bar", lip=True, roof_rails=False, drone_rack=True)   # v8: sharper face, drone carrier on the roof
# traffic police fleet variants (same yellow/blue check livery, different bodies)
SPECS["strix"] = derive("solenne", brand="Veyra", model="Strix", badge="STRIX", paint=(0.93, 0.93, 0.92), cls="Traffic police pursuit sedan",
    lightbar="police", livery="traffic", push_bar=True, rim_style="split5", wood=None, head_style="split2", lip=True)
SPECS["harrier"] = derive("vanta", brand="Aurex", model="Harrier", badge="HARRIER", paint=(0.93, 0.93, 0.92), cls="Traffic police supercar",
    lightbar="police", livery="traffic", rim_style="y5", wood=None, head_style="cring")
SPECS["marshal"] = derive("crest", brand="Brannock", model="Marshal", badge="MARSHAL", paint=(0.93, 0.93, 0.92), cls="Traffic police crossover",
    lightbar="police", livery="traffic", push_bar=True, rim_style="six", wood=None, head_style="cring")
SPECS["bastion"] = derive("haul", brand="Corvan", model="Bastion", badge="BASTION", paint=(0.93, 0.93, 0.92), cls="Traffic police high-roof unit",
    lightbar="police", livery="traffic", push_bar=True, rim_style="six", wood=None, head_style="quad", rear_seats=False)
def _ambulance():
    """Box-body rescue ambulance: the Ridge truck cab, chassis stretched behind the cab, bed replaced by a tall patient module."""
    R = SPECS["ridge"]; kr, cut = 1.9, -0.60
    cab, kf = 1.25, 0.62                                                     # short truck nose: everything ahead of the windscreen base x0.62
    F = lambda x: cab + (x - cab) * kf if x > cab else (x if x >= cut else cut + (x - cut) * kr)
    rear_end = F(-R["L"]); front_end = F(R["L"]); sh = (front_end + rear_end) / 2      # recentre so the body runs -L..L
    T = lambda x: F(x) - sh
    Zs = 1.0                                                    # keep the proven cab height (scaling it broke the windscreen cut)
    tl = lambda L: [(T(x), z * Zs) for x, z in L]
    L2 = (front_end - rear_end) / 2
    d = derive("ridge", brand="Corvan", model="Rescue", badge="RESCUE", paint=(0.62, 0.015, 0.01), cls="Rescue ambulance",
               lightbar="medic", livery=None, amb_box=True, rim_style="steel", wood=None, rear_seats=False, head_style="square")
    d.update(L=L2, ZB=tl(R["ZB"]), ZT=tl(R["ZT"]), HW=[(T(x), y) for x, y in R["HW"]], ZTOP=tl(R["ZTOP"]),
              glass=dict(side=(T(R["glass"]["side"][0]), T(R["glass"]["side"][1])), b=tuple(T(v) for v in R["glass"]["b"]), ws=T(R["glass"]["ws"]), rw=T(R["glass"]["rw"])),
             axles=(T(R["axles"][0]), T(R["axles"][1]) - 0.15), wheel_r=0.44,
             doors=[T(v) for v in R["doors"]], handles=[(T(a), T(b)) for a, b in R["handles"]],
             mirror=(T(R["mirror"][0]), R["mirror"][1] + 0.08, R["mirror"][2] + 0.05), side_script=(T(R["side_script"][0]), R["side_script"][1]),
             exhaust=[T(v) for v in R["exhaust"]], bed=(T(R["bed"][0]), T(R["bed"][1]), R["bed"][2] * Zs),
             GH_=None)
    d["GH"] = (T(R["GH"][0]), T(R["GH"][1])); d.pop("GH_")   # GH is (cab rear x, windscreen base x): both are positions
    for k in ("sill_z", "handle_z", "exhaust_z", "rear_logo_z", "wordmark_z", "intake", "diffuser", "grille_h", "rear_line_z"):
        if R.get(k) is not None: d[k] = R[k] * Zs
    d["head"] = (R["head"][0] * Zs,) + tuple(R["head"][1:]); d["tail"] = (R["tail"][0] * Zs, R["tail"][1]); d["grille"] = (R["grille"][0] * Zs, R["grille"][1])
    d["mirror"] = (d["mirror"][0], d["mirror"][1], R["mirror"][2] * Zs + 0.05); d["side_script"] = (d["side_script"][0], R["side_script"][1] * Zs)
    d["wheel_r"] = 0.44
    # blunt truck nose: hood stays high to the front, square corners
    Lf = d["L"]; xc = T(cab)                                   # hood drops below eye height ahead of the cowl
    d["ZT"] = [p for p in d["ZT"] if p[0] <= xc] + [(xc + 0.16, 1.15), (Lf - 0.12, 1.09), (Lf, 1.01)]
    d["ZB"] = [p for p in d["ZB"] if p[0] < Lf - 0.45] + [(Lf - 0.35, 0.37), (Lf - 0.1, 0.40), (Lf, 0.47)]
    d["HW"] = [p for p in d["HW"] if p[0] < Lf - 0.45] + [(Lf - 0.35, 1.0), (Lf - 0.1, 0.99), (Lf, 0.95)]
    d.update(head_style="truck", head=(0.86, 0.42, 0.90), grille=(0.76, 0.36), grille_h=0.20, intake=0.40, push_bar=False)
    return d
SPECS["medic"] = _ambulance()
SPECS["lyra"] = derive("solenne", brand="Aurex", model="Lyra", badge="LYRA GT", paint=(0.55, 0.56, 0.58), cls="Grand tourer coupe",
    head_style="wrap", tail_style="split", rim_style="mesh", sw_style="sport", dash_style="wide", lip=True,
    GH=(-1.75, 1.0), ZTOP=[(-1.75, 0.99), (-1.45, 1.08), (-1.1, 1.21), (-0.75, 1.30), (-0.4, 1.345), (-0.05, 1.35), (0.25, 1.32), (0.5, 1.22), (0.74, 1.08), (1.0, 0.955)],
    glass=dict(side=(-1.30, 0.70), b=None, ws=0.30, rw=-0.95), doors=[0.88, -0.78], handles=[(-0.42, -0.60)], trunk_x=-1.78)
SPECS["tallis"] = derive("crest", brand="Veyra", model="Tallis", badge="TALLIS", paint=(0.22, 0.02, 0.03), cls="Luxury SUV",
    head_style="wrap", tail_style="bar", rim_style="multi10", sw_style="modern", dash_style="wide", engine="v8", wood=(0.12, 0.05, 0.02),
    ZTOP=[(z[0], z[1] + (0.04 if 0 < i < 8 else 0)) for i, z in enumerate(SPECS["crest"]["ZTOP"])], wheel_r=0.39, info=(0.32, 0.14, 0.02, -0.2))

for k, v in SPECS.items():
    SPECS[k] = {**BASE, **v, "id": k}

# city bus: the van body stretched to ~9 m, taller and wider, with a long window line
def _bus():
    k, w = 1.75, 1.18
    sx = lambda L: [(x * k, z) for x, z in L]
    d = derive("haul", brand="Corvan", model="Transit 9", badge="TRANSIT", paint=(0.004, 0.10, 0.36), cls="City bus", livery="bus", rim_style="steel")
    d.update(L=2.60 * k,
        ZB=[(x * k, z) for x, z in SPECS["haul"]["ZB"]],
        ZT=[(-4.55, 1.05), (-4.45, 1.10), (-4.2, 1.12), (3.6, 1.12), (4.15, 1.08), (4.4, 1.0), (4.55, 0.85)],
        HW=[(x * k, y * w) for x, y in SPECS["haul"]["HW"]],
        ZTOP=[(-4.47, 1.12), (-4.44, 2.85), (-4.30, 2.92), (3.9, 2.92), (4.2, 2.80), (4.38, 2.0), (4.45, 1.12)],
        GH=(-4.45, 4.42), glass=dict(side=(-4.05, 4.0), b=None, ws=4.02, rw=-99),
        axles=(3.05, -2.55), wheel_r=0.50, track=(0.84 * w, 0.84 * w),
        doors=[4.0, 3.0, 0.6, -0.6], sill_z=0.34, handle_z=1.00, handles=[(3.5, 1.04)],
        mirror=(4.30, 1.34, 2.05), head=(0.84 * w, 0.42, 0.95), tail=(1.10, 0.98), grille=(0.62, 0.52),
        exhaust=[-1.2], rear_logo_z=2.2, wordmark_z=1.7, side_script=(3.4, 0.70))
    return d
SPECS["transit"] = _bus()
STYLE["transit"] = ("steel", "truck", "classic", "diesel")
SPECS["sweep"] = derive("ridge", brand="Corvan", model="Sweep", badge="SWEEP", paint=(0.90, 0.90, 0.88), cls="Street sweeper",
    lightbar="dot", livery="sweeper", rim_style="steel", sweeper=True, wood=None)
STYLE["sweep"] = ("steel", "truck", "classic", "diesel")
