# make        build for this machine      make qnx   build for QNX 8.0 (ARM)
# make test   check the safety logic      make cheat try every cheat, end to end
PROGS := power interlock rig sensor1 sensor2 view record ctl cheat
WARN := -std=gnu11 -O2 -Wall -Wextra -Icore -Isrc
QCC ?= qcc -Vgcc_ntoaarch64le

all: $(PROGS:%=build/host/davy-%)
qnx: $(PROGS:%=build/qnx/davy-%)

build/host/davy-sensor%: src/sensor.c src/port_posix.c src/port_common.c core/davy.c src/port.h core/davy.h
	@mkdir -p $(@D)
	$(CC) $(WARN) -DSENSOR=$* $(filter %.c,$^) -o $@

build/host/davy-%: src/%.c src/port_posix.c src/port_common.c core/davy.c src/port.h core/davy.h
	@mkdir -p $(@D)
	$(CC) $(WARN) $(filter %.c,$^) -o $@

build/qnx/davy-sensor%: src/sensor.c src/port_qnx.c src/port_common.c core/davy.c src/port.h core/davy.h
	@mkdir -p $(@D)
	$(QCC) $(WARN) -D_QNX_SOURCE -DSENSOR=$* $(filter %.c,$^) -lsocket -lsecpol -o $@

build/qnx/davy-%: src/%.c src/port_qnx.c src/port_common.c core/davy.c src/port.h core/davy.h
	@mkdir -p $(@D)
	$(QCC) $(WARN) -D_QNX_SOURCE $(filter %.c,$^) -lsocket -lsecpol -o $@

build/test: core/test_davy.c core/davy.c core/davy.h src/port.h
	@mkdir -p $(@D)
	$(CC) $(WARN) -fsanitize=address,undefined -pthread $(filter %.c,$^) -o $@

build/robot: core/robot.c core/davy.c core/davy.h
	@mkdir -p $(@D)
	$(CC) $(WARN) $(filter %.c,$^) -o $@

test: build/test build/robot
	build/test
	build/test --trace | node web/parity.mjs
	build/robot

cheat: all
	sh davy.sh cheat

clean:
	rm -rf build/host build/qnx build/test build/robot   # not build/image: the QNX disk takes a while to rebuild
.PHONY: all qnx test cheat clean
