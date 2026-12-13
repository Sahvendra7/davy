# make        build for this machine      make qnx   build for QNX 8.0 (ARM)
# make test   check the safety logic      make cheat try every cheat, end to end
# RELEASE=1   build into build/host-release or build/qnx-release, with no demonstration mode: DAVY_UNGUARDED is ignored
PROGS := power interlock rig sensor1 sensor2 view record ctl cheat probe
WARN := -std=gnu11 -O2 -Wall -Wextra -Icore -Isrc
QCC ?= qcc -Vgcc_ntoaarch64le
R := $(if $(RELEASE),-release)
WARN += $(if $(RELEASE),-DDAVY_RELEASE)

all: $(PROGS:%=build/host$(R)/davy-%)
qnx: $(PROGS:%=build/qnx$(R)/davy-%)

build/host$(R)/davy-sensor%: src/sensor.c src/port_posix.c src/port_common.c core/davy.c core/chain.c src/port.h core/davy.h core/chain.h core/gate.h
	@mkdir -p $(@D)
	$(CC) $(WARN) -DSENSOR=$* $(filter %.c,$^) -o $@

build/host$(R)/davy-%: src/%.c src/port_posix.c src/port_common.c core/davy.c core/chain.c src/port.h core/davy.h core/chain.h core/gate.h
	@mkdir -p $(@D)
	$(CC) $(WARN) $(filter %.c,$^) -o $@

build/qnx$(R)/davy-sensor%: src/sensor.c src/port_qnx.c src/port_common.c core/davy.c core/chain.c src/port.h core/davy.h core/chain.h core/gate.h
	@mkdir -p $(@D)
	$(QCC) $(WARN) -D_QNX_SOURCE -DSENSOR=$* $(filter %.c,$^) -lsocket -lsecpol -o $@

build/qnx$(R)/davy-%: src/%.c src/port_qnx.c src/port_common.c core/davy.c core/chain.c src/port.h core/davy.h core/chain.h core/gate.h
	@mkdir -p $(@D)
	$(QCC) $(WARN) -D_QNX_SOURCE $(filter %.c,$^) -lsocket -lsecpol -o $@

build/test: core/test_davy.c core/davy.c core/chain.c core/davy.h core/chain.h core/gate.h src/port.h
	@mkdir -p $(@D)
	$(CC) $(WARN) -fsanitize=address,undefined -pthread $(filter %.c,$^) -o $@

build/coal: core/coal.c core/davy.c core/davy.h core/model.h
	@mkdir -p $(@D)
	$(CC) $(WARN) $(filter %.c,$^) -o $@

build/robot: core/robot.c core/davy.c core/davy.h core/gate.h
	@mkdir -p $(@D)
	$(CC) $(WARN) $(filter %.c,$^) -o $@

test: build/test build/robot build/coal
	build/test
	build/test --trace | node web/parity.mjs
	build/robot
	build/coal

cheat: all
	sh davy.sh cheat

clean:
	rm -rf build/host build/qnx build/host-release build/qnx-release build/test build/robot build/coal   # not build/image: the QNX disk takes a while to rebuild
.PHONY: all qnx test cheat clean
